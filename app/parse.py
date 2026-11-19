"""Turn PDF, DOCX, Markdown/TXT and HTML into sections with a heading path."""

from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass, field

MD_HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
FENCE = re.compile(r"^\s*(```|~~~)")
# MkDocs "blocks" syntax (`/// note | Title` ... `///`), common in docs repos: markers are noise.
MD_BLOCK = re.compile(r"^\s*/{3,}\s*([A-Za-z][\w-]*)?\s*(?:\|\s*(.*?))?\s*$")
_BLOCK_LABELS = {"note", "tip", "warning", "info", "danger", "check", "example", "details"}


class UnsupportedFileError(ValueError):
    pass


@dataclass
class Section:
    heading_path: list[str]
    text: str
    page_or_url: str = ""


@dataclass
class ParsedDoc:
    title: str
    sections: list[Section] = field(default_factory=list)


def sniff_kind(data: bytes, filename: str) -> str:
    """Detect the real file type from magic bytes. The extension is only a tie-breaker."""
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                if "word/document.xml" in zf.namelist():
                    return "docx"
        except zipfile.BadZipFile:
            pass
        raise UnsupportedFileError("zip archive that is not a .docx file")
    head = data[:4096]
    if b"\x00" in head:
        raise UnsupportedFileError("binary file type is not supported")
    try:
        data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise UnsupportedFileError("text files must be UTF-8") from exc
    if head.lstrip().lower().startswith((b"<!doctype html", b"<html")):
        raise UnsupportedFileError("upload HTML by adding its URL instead")
    return "md"


def parse_markdown(text: str, title: str = "", page_or_url: str = "") -> ParsedDoc:
    """Split Markdown by headings. Headings inside fenced code blocks are ignored."""
    sections: list[Section] = []
    stack: list[tuple[int, str]] = []
    buf: list[str] = []
    in_fence = False
    doc_title = title

    def flush() -> None:
        body = "\n".join(buf).strip()
        if body:
            sections.append(Section([h for _, h in stack], body, page_or_url))
        buf.clear()

    for line in text.splitlines():
        if FENCE.match(line):
            in_fence = not in_fence
            buf.append(line)
            continue
        b = None if in_fence else MD_BLOCK.match(line)
        if b:
            kind, label = (b.group(1) or "").lower(), b.group(2)
            if kind in _BLOCK_LABELS or (label and kind != "tab"):
                buf.append(f"{label or kind.capitalize()}:")
            continue
        m = None if in_fence else MD_HEADING.match(line)
        if m:
            flush()
            level, heading = len(m.group(1)), _clean_heading(m.group(2))
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, heading))
            if level == 1 and not doc_title:
                doc_title = heading
            continue
        buf.append(line)
    flush()
    return ParsedDoc(doc_title or "Untitled", sections)


def _clean_heading(h: str) -> str:
    h = re.sub(r"\{\s*#[^}]*\}", "", h)  # "{ #anchor }" attribute lists
    h = re.sub(r"[`*_]", "", h)
    return h.strip()


def parse_pdf(data: bytes, title: str = "") -> ParsedDoc:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    meta_title = ""
    try:
        meta_title = (reader.metadata.title or "") if reader.metadata else ""
    except Exception:  # noqa: S110 - broken metadata must not block parsing
        pass
    doc_title = title or meta_title or "PDF document"
    sections = []
    for i, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            sections.append(Section([doc_title], text, f"page {i}"))
    if not sections:
        raise UnsupportedFileError("no extractable text (scanned PDFs need OCR, not supported)")
    return ParsedDoc(doc_title, sections)


def parse_docx(data: bytes, title: str = "") -> ParsedDoc:
    import docx

    document = docx.Document(io.BytesIO(data))
    doc_title = title or (document.core_properties.title or "") or "Word document"
    sections: list[Section] = []
    stack: list[tuple[int, str]] = []
    buf: list[str] = []

    def flush() -> None:
        body = "\n".join(buf).strip()
        if body:
            sections.append(Section([h for _, h in stack] or [doc_title], body, ""))
        buf.clear()

    for para in document.paragraphs:
        style = (para.style.name if para.style is not None else "") or ""
        text = para.text.strip()
        if not text:
            continue
        m = re.match(r"Heading (\d)", style)
        if m or style == "Title":
            flush()
            level = int(m.group(1)) if m else 0
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, text))
            continue
        bullet = "- " if "List" in style else ""
        buf.append(bullet + text)
    flush()
    for table in document.tables:
        rows = [" | ".join(c.text.strip() for c in row.cells) for row in table.rows]
        if rows:
            sections.append(Section([doc_title, "Table"], "\n".join(rows), ""))
    return ParsedDoc(doc_title, sections)


def parse_html(html: str, url: str) -> ParsedDoc:
    """Extract main content (drops navigation, footers) with trafilatura, as Markdown."""
    import trafilatura

    md = trafilatura.extract(
        html,
        url=url,
        output_format="markdown",
        include_links=False,
        include_tables=True,
        include_comments=False,
        favor_precision=False,
    )
    meta = trafilatura.extract_metadata(html, default_url=url)
    title = (meta.title if meta and meta.title else "") or url
    return parse_markdown(md or "", title=title, page_or_url=url)


def parse_bytes(data: bytes, kind: str, filename: str, page_or_url: str = "") -> ParsedDoc:
    stem = re.sub(r"\.[A-Za-z0-9]+$", "", filename)
    if kind == "pdf":
        return parse_pdf(data, "")
    if kind == "docx":
        return parse_docx(data, "")
    text = data.decode("utf-8")
    text = re.sub(r"^\{\*.*?\*\}\s*$", "", text, flags=re.M)  # mkdocs include directives
    doc = parse_markdown(text, page_or_url=page_or_url)
    if doc.title == "Untitled":
        doc.title = stem
    return doc
