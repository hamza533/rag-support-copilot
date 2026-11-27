"""Heading-aware chunking with a token limit and overlap."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

from app.parse import Section


@dataclass
class ChunkDraft:
    text: str
    heading_path: str
    page_or_url: str
    token_count: int

    @property
    def text_hash(self) -> str:
        return hashlib.sha256(f"{self.heading_path}\n{self.text}".encode()).hexdigest()


def count_tokens(text: str) -> int:
    """Approximate token count (~4 characters per token for English).

    Close enough for chunk sizing; exact counts for cost come from the provider's usage data.
    """
    return max(1, (len(text) + 3) // 4)


def _split_units(text: str) -> list[str]:
    """Paragraphs, keeping fenced code blocks whole where possible."""
    units: list[str] = []
    buf: list[str] = []
    in_fence = False
    for line in text.splitlines():
        if re.match(r"^\s*(```|~~~)", line):
            in_fence = not in_fence
        if not line.strip() and not in_fence:
            if buf:
                units.append("\n".join(buf))
                buf = []
            continue
        buf.append(line)
    if buf:
        units.append("\n".join(buf))
    return units


def _split_long(unit: str, max_tokens: int) -> list[str]:
    """Split one oversized paragraph by sentences, then by words."""
    if count_tokens(unit) <= max_tokens:
        return [unit]
    pieces: list[str] = []
    cur = ""
    for sent in re.split(r"(?<=[.!?])\s+|\n", unit):
        if count_tokens(sent) > max_tokens:
            words = sent.split()
            step = max(1, max_tokens * 3 // 4)  # ~0.75 words per token
            for i in range(0, len(words), step):
                if cur:
                    pieces.append(cur)
                    cur = ""
                pieces.append(" ".join(words[i : i + step]))
            continue
        candidate = f"{cur} {sent}".strip()
        if count_tokens(candidate) > max_tokens and cur:
            pieces.append(cur)
            cur = sent
        else:
            cur = candidate
    if cur:
        pieces.append(cur)
    return pieces


def _tail(text: str, tokens: int) -> str:
    """The last ~`tokens` tokens of text, cut at a word boundary."""
    if tokens <= 0:
        return ""
    chars = tokens * 4
    if len(text) <= chars:
        return text
    cut = text[-chars:]
    space = cut.find(" ")
    return cut[space + 1 :] if 0 <= space < len(cut) - 1 else cut


def chunk_sections(
    sections: list[Section], max_tokens: int = 400, overlap_tokens: int = 60
) -> list[ChunkDraft]:
    """Chunks never cross a section (heading) boundary. Long sections get overlapping chunks."""
    drafts: list[ChunkDraft] = []
    for section in sections:
        path = " > ".join(h for h in section.heading_path if h)
        units: list[str] = []
        for unit in _split_units(section.text):
            units.extend(_split_long(unit, max_tokens))
        cur: list[str] = []
        cur_tokens = 0
        for unit in units:
            t = count_tokens(unit)
            if cur and cur_tokens + t > max_tokens:
                body = "\n\n".join(cur)
                drafts.append(ChunkDraft(body, path, section.page_or_url, count_tokens(body)))
                overlap = _tail(body, overlap_tokens)
                cur = [overlap] if overlap else []
                cur_tokens = count_tokens(overlap) if overlap else 0
            cur.append(unit)
            cur_tokens += t
        if cur:
            body = "\n\n".join(cur)
            drafts.append(ChunkDraft(body, path, section.page_or_url, count_tokens(body)))
    return [d for d in drafts if d.text.strip()]


def embedding_text(title: str, draft: ChunkDraft) -> str:
    """What gets embedded: title and heading path give short chunks their context."""
    return f"{title}\n{draft.heading_path}\n\n{draft.text}".strip()
