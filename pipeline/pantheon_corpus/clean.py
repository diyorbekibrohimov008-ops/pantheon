from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass

from pantheon_corpus.fetch import RawDoc


@dataclass
class Section:
    label: str
    text: str


_PG_START_RE = re.compile(
    r"\*{3}\s*START OF (?:THE |THIS )?PROJECT GUTENBERG[^\n]*\*{3}",
    re.IGNORECASE,
)
_PG_END_RE = re.compile(
    r"(?:\*{3}\s*END OF (?:THE |THIS )?PROJECT GUTENBERG[^\n]*\*{3}|^End of (?:the )?Project Gutenberg[^\n]*)",
    re.IGNORECASE | re.MULTILINE,
)

_FRONT_MATTER_HEADING_RE = re.compile(
    r"^(?:PREFACE|INTRODUCTION|TRANSLATOR['’]?S?\s+(?:NOTE|NOTES|PREFACE|INTRODUCTION)|"
    r"EDITOR['’]?S?\s+(?:NOTE|NOTES|PREFACE|INTRODUCTION)|PREFATORY\s+NOTE|FOREWORD|"
    r"TRANSCRIBER['’]?S?\s+NOTES?(?:\s+[^\n]{0,60})?|"
    r"CONTENTS|TABLE\s+OF\s+CONTENTS|BIOGRAPHICAL\s+(?:SKETCH|NOTE)|"
    r"LIFE\s+OF\s+[A-Z\s\.]+)\s*[:.]?$",
    re.IGNORECASE,
)

_BODY_HEADING_RE = re.compile(
    r"^(?:"
    r"(?:CHAPTER|BOOK|PART|LETTER|EPISTLE|ACT|SCENE|ESSAY|SECTION|MAXIM|DISCOURSE|ORATION|MEDITATION|SPEECH|TREATISE|THE\s+CRISIS|CRISIS)"
    r"(?:\s+[A-Z0-9][A-Z0-9\s,\.'\"\-:;\(\)\?\!—–’“”]{0,80})?\.?|"
    r"(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+"
    r"(?:ESSAY|PART|BOOK|CHAPTER|DISCOURSE|TREATISE|DIALOGUE|MEDITATION|SECTION|SPEECH)"
    r"(?:[\.\:\-\s][A-Z0-9\s,\.'\"\-:;\(\)\?\!—–’“”]{0,80})?|"
    r"(?:Chapter|Book|Part|Letter|Epistle|Act|Scene|Essay|Section|Maxim|Discourse|Oration|Meditation|Speech)"
    r"\s+(?:[IVXLCDM]{1,7}|\d{1,4})(?:[\.:\-\s][^\n]{0,70})?|"
    r"ACT\s+[IVXLCDM\d]+,\s*SCENE\s+[IVXLCDM\d]+|"
    r"[IVXLCDM]{1,7}\.?"
    r")$"
)

_PAGE_NUM_RE = re.compile(
    r"^(?:[-—\[\(]?\s*\d{1,4}\s*[-—\]\)]?|page\s+\d+)$", re.IGNORECASE
)
_BRACKET_NOTE_RE = re.compile(
    r"\[(?:Footnote|Illustration|Transcriber['’]?s?\s+Notes?)[^\]]*\]",
    re.IGNORECASE | re.DOTALL,
)
_PG_LEAK_LINE_RE = re.compile(
    r"^\s*(?:Produced by\b|Updated editions will replace\b|Project Gutenberg|www\.gutenberg|E-?text prepared by\b|Transcriber['’]?s?\s+Notes?|Digitized by\b|Internet Archive\b|Original from\b).*$",
    re.IGNORECASE | re.MULTILINE,
)
_LEAK_ANYWHERE_RE = re.compile(
    r"(?:project gutenberg|www\.gutenberg|internet archive|digitized by|transcriber['’]?s?\s+notes?|e-?text\s+(?:released|prepared)\s+by)",
    re.IGNORECASE,
)
_TRIPLE_STAR_RE = re.compile(r"^\s*\*\s*\*\s*\*\s*$", re.MULTILINE)


def _strip_gutenberg_markers(text: str) -> str:
    start_m = _PG_START_RE.search(text)
    if start_m:
        text = text[start_m.end() :]
    end_m = _PG_END_RE.search(text)
    if end_m:
        text = text[: end_m.start()]
    # Strip leading PG/transcriber preamble blocks separated by *** lines
    for _ in range(4):
        m = _TRIPLE_STAR_RE.search(text[:6000])
        if not m:
            break
        prefix = text[: m.start()]
        if _LEAK_ANYWHERE_RE.search(prefix) or re.search(r"\b(?:e-?text|ebook|transcriber)\b", prefix, re.IGNORECASE):
            text = text[m.end() :]
        else:
            break
    text = _PG_LEAK_LINE_RE.sub("", text)
    return text


def _clean_ocr(text: str) -> str:
    text = re.sub(r"([^\W\d_])-\n([^\W\d_])", r"\1\2", text)
    lines = text.splitlines()
    stripped_counts: Counter[str] = Counter(
        ln.strip()
        for ln in lines
        if ln.strip() and len(ln.strip()) <= 80 and not _BODY_HEADING_RE.match(ln.strip())
    )
    repeated_headers = {ln for ln, cnt in stripped_counts.items() if cnt > 5}

    kept: list[str] = []
    for ln in lines:
        s = ln.strip()
        if not s:
            kept.append("")
            continue
        if _PAGE_NUM_RE.match(s) or s in repeated_headers:
            continue
        kept.append(ln)
    return "\n".join(kept)


def _normalize_paragraphs(text: str) -> str:
    text = re.sub(r"\n{3,}", "\n\n", text)
    paras: list[str] = []
    for block in text.split("\n\n"):
        cleaned = " ".join(part.strip() for part in block.splitlines() if part.strip())
        if not cleaned:
            continue
        if _LEAK_ANYWHERE_RE.search(cleaned):
            if len(cleaned.split()) < 300:
                continue
            # Long paragraph containing a leak sentence: remove only the leaking sentence(s)
            kept_sents = [
                sent for sent in re.split(r"(?<=[.!?])\s+", cleaned)
                if not _LEAK_ANYWHERE_RE.search(sent)
            ]
            cleaned = " ".join(kept_sents).strip()
            if not cleaned:
                continue
        paras.append(cleaned)
    return "\n\n".join(paras)


def _is_heading(line: str) -> bool:
    s = line.strip()
    if not s or len(s) > 100:
        return False
    if _FRONT_MATTER_HEADING_RE.match(s):
        return True
    if _BODY_HEADING_RE.match(s):
        return True
    return False


def clean(doc: RawDoc) -> list[Section]:
    """Strip source boilerplate, clean OCR artifacts, drop front matter, and split sections."""
    text = doc.text.replace("\r\n", "\n").replace("\r", "\n")

    if doc.kind == "gutenberg" or _PG_START_RE.search(text) or _PG_END_RE.search(text):
        text = _strip_gutenberg_markers(text)

    text = _BRACKET_NOTE_RE.sub("", text)

    if doc.kind == "ocr":
        text = _clean_ocr(text)

    text = _PG_LEAK_LINE_RE.sub("", text)

    raw_sections: list[tuple[str, list[str], bool]] = []
    current_label = ""
    current_lines: list[str] = []
    current_is_front = False

    for ln in text.splitlines():
        s = ln.strip()
        if _is_heading(s):
            if current_lines and any(x.strip() for x in current_lines):
                raw_sections.append((current_label, current_lines, current_is_front))
            current_label = s.rstrip(".") if re.fullmatch(r"[IVXLCDM]{1,7}\.?", s) else s
            current_lines = []
            current_is_front = bool(_FRONT_MATTER_HEADING_RE.match(s))
        else:
            current_lines.append(ln)

    if current_lines and any(x.strip() for x in current_lines):
        raw_sections.append((current_label, current_lines, current_is_front))

    normalized: list[tuple[str, str, bool]] = []
    for lbl, lines, is_front in raw_sections:
        body = _normalize_paragraphs("\n".join(lines))
        if body:
            normalized.append((lbl, body, is_front))

    non_front_words = sum(len(body.split()) for _, body, is_front in normalized if not is_front)
    total_words = sum(len(body.split()) for _, body, _ in normalized)
    has_non_front = any(not is_front and lbl != "" for lbl, _, is_front in normalized)

    sections: list[Section] = []
    seen_body = False
    for lbl, body, is_front in normalized:
        if is_front:
            wcount = len(body.split())
            # Never let a front-matter heading swallow the actual book body when custom headings are used
            if wcount > 2000 and non_front_words < max(1000, int(total_words * 0.25)):
                pass
            else:
                continue
        if not seen_body and lbl == "" and has_non_front:
            if len(body.split()) < 400 or re.search(
                r"\b(?:translator|contents|introduction|preface|copyright|printed by|edition)\b",
                body,
                re.IGNORECASE,
            ):
                continue
        seen_body = True
        sections.append(Section(label=lbl, text=body))

    return sections
