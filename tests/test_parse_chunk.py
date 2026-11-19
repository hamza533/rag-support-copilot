import io
import itertools
import zipfile

import pytest

from app.chunking import chunk_sections, count_tokens
from app.parse import Section, UnsupportedFileError, parse_markdown, sniff_kind

MD = """# Guide

Intro text.

## Install

Run pip.

```bash
# not a heading
pip install fastapi
```

### Extras

More details.

## Usage {#usage}

Use it.
"""


def test_markdown_heading_paths_and_fences() -> None:
    doc = parse_markdown(MD, page_or_url="https://x.io/guide/")
    assert doc.title == "Guide"
    paths = [s.heading_path for s in doc.sections]
    assert paths == [
        ["Guide"],
        ["Guide", "Install"],
        ["Guide", "Install", "Extras"],
        ["Guide", "Usage"],
    ]
    assert "# not a heading" in doc.sections[1].text
    assert all(s.page_or_url == "https://x.io/guide/" for s in doc.sections)


def test_chunks_respect_token_limit_and_overlap() -> None:
    body = "\n\n".join(f"Paragraph {i} " + "word " * 60 for i in range(20))
    drafts = chunk_sections([Section(["Doc", "Big"], body, "p")], max_tokens=200, overlap_tokens=30)
    assert len(drafts) > 3
    assert all(d.token_count <= 200 + 40 for d in drafts)
    assert all(d.heading_path == "Doc > Big" for d in drafts)
    # overlap: the start of each chunk repeats the tail of the previous one
    for prev, nxt in itertools.pairwise(drafts):
        assert nxt.text.split()[0] in prev.text


def test_chunks_never_cross_sections() -> None:
    drafts = chunk_sections([Section(["A"], "alpha text"), Section(["B"], "beta text")])
    assert [d.heading_path for d in drafts] == ["A", "B"]


def test_count_tokens() -> None:
    assert count_tokens("a" * 400) == 100


def test_sniff_by_magic_bytes_not_extension() -> None:
    assert sniff_kind(b"%PDF-1.7\n...", "notes.txt") == "pdf"
    assert sniff_kind(b"# hello", "report.pdf") == "md"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("word/document.xml", "<w/>")
    assert sniff_kind(buf.getvalue(), "x.bin") == "docx"


@pytest.mark.parametrize(
    "data",
    [
        b"\x89PNG\r\n\x1a\n\x00\x00",
        b"PK\x03\x04garbage",
        b"<!DOCTYPE html><html>",
        b"\xff\xfe\x00bad",
    ],
)
def test_sniff_rejects_unsupported(data: bytes) -> None:
    with pytest.raises(UnsupportedFileError):
        sniff_kind(data, "file")


def test_mkdocs_block_markers_are_removed() -> None:
    md = "\n".join(
        [
            "# T",
            "/// note | Technical Details",
            "Paths are typed.",
            "///",
            "//// tab | Python",
            "x",
            "////",
            "```",
            "///",
            "```",
        ]
    )
    body = parse_markdown(md).sections[0].text
    assert "Technical Details:" in body
    assert "tab" not in body and "| Python" not in body
    assert body.count("///") == 1  # only the one inside the code fence
