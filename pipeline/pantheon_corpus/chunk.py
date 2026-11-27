from __future__ import annotations

import re
from dataclasses import dataclass

from pantheon_corpus.clean import Section


@dataclass
class Chunk:
    work_idx: int
    section: str
    text: str
    orig_text: str | None = None


_SENTENCE_SPLIT_RE = re.compile(
    r"(?:(?<=[.!?؟])\s+(?=[^\s])|(?<=[。！？]))"
)
_CJK_CHAR_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]")


def effective_wc(text: str) -> int:
    """Count words for space-delimited scripts and word-equivalents for CJK scripts."""
    space_words = len(text.split())
    cjk_chars = len(_CJK_CHAR_RE.findall(text))
    if cjk_chars > space_words * 2:
        return max(space_words, int(round(cjk_chars / 2.2)))
    return space_words


def _wc(text: str) -> int:
    return effective_wc(text)


def _split_long_unit(sent: str, max_words: int) -> list[str]:
    cjk_chars = len(_CJK_CHAR_RE.findall(sent))
    words = sent.split()
    if cjk_chars > len(words) * 2:
        char_step = max(120, int(max_words * 1.6))
        return [sent[i : i + char_step].strip() for i in range(0, len(sent), char_step) if sent[i : i + char_step].strip()]
    step = max(40, max_words // 3)
    return [" ".join(words[i : i + step]) for i in range(0, len(words), step)]


def _split_into_units(text: str, max_words: int) -> list[str]:
    units: list[str] = []
    for para in text.split("\n\n"):
        para = para.strip()
        if not para:
            continue
        if _wc(para) <= max_words // 2:
            units.append(para)
            continue
        sentences = _SENTENCE_SPLIT_RE.split(para)
        for sent in sentences:
            sent = sent.strip()
            if not sent:
                continue
            if _wc(sent) <= max_words // 2:
                units.append(sent)
            else:
                units.extend(_split_long_unit(sent, max_words))
    return units


def _merge_short_sections(sections: list[Section], min_words: int) -> list[Section]:
    if not sections:
        return []
    merged: list[Section] = []
    pending: Section | None = None

    for sec in sections:
        if not sec.text.strip():
            continue
        if pending is None:
            if _wc(sec.text) < min_words:
                pending = sec
            else:
                merged.append(sec)
        else:
            if pending.label and sec.label and pending.label != sec.label:
                label = f"{pending.label} / {sec.label}"
            else:
                label = sec.label or pending.label
            combined = Section(label=label, text=f"{pending.text}\n\n{sec.text}")
            if _wc(combined.text) < min_words:
                pending = combined
            else:
                merged.append(combined)
                pending = None

    if pending is not None:
        if merged:
            prev = merged[-1]
            if prev.label and pending.label and prev.label != pending.label:
                label = f"{prev.label} / {pending.label}"
            else:
                label = prev.label or pending.label
            merged[-1] = Section(label=label, text=f"{prev.text}\n\n{pending.text}")
        else:
            merged.append(pending)

    return merged


def chunk_sections(
    sections: list[Section],
    work_idx: int,
    target: int = 300,
    min_words: int = 80,
    max_words: int = 380,
    overlap: int = 40,
) -> list[Chunk]:
    """Chunk sections into bounded overlapping passages without crossing section boundaries."""
    merged_sections = _merge_short_sections(sections, min_words)
    chunks: list[Chunk] = []

    for sec in merged_sections:
        units = _split_into_units(sec.text, max_words=max_words)
        if not units:
            continue

        buf: list[str] = []
        buf_words = 0

        for unit in units:
            uw = _wc(unit)
            if buf and (buf_words + uw > max_words or (buf_words >= target and buf_words >= min_words)):
                chunk_text = "\n\n".join(buf)
                chunks.append(Chunk(work_idx=work_idx, section=sec.label, text=chunk_text))

                if overlap > 0:
                    tail_words = chunk_text.split()[-overlap:]
                    overlap_str = " ".join(tail_words)
                    buf = [overlap_str] if overlap_str else []
                    buf_words = len(tail_words)
                else:
                    buf = []
                    buf_words = 0

            buf.append(unit)
            buf_words += uw

        if buf:
            final_text = "\n\n".join(buf)
            if (
                chunks
                and chunks[-1].section == sec.label
                and _wc(final_text) <= overlap + 15
                and _wc(chunks[-1].text) + (_wc(final_text) - overlap) <= max_words
            ):
                extra = " ".join(final_text.split()[overlap:]).strip()
                if extra:
                    chunks[-1] = Chunk(
                        work_idx=work_idx,
                        section=sec.label,
                        text=f"{chunks[-1].text}\n\n{extra}",
                    )
            else:
                chunks.append(Chunk(work_idx=work_idx, section=sec.label, text=final_text))

    return chunks
