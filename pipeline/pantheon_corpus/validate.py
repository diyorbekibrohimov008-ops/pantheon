from __future__ import annotations

import gzip
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from pantheon_corpus.chunk import Chunk

_LEAK_RE = re.compile(
    r"(project gutenberg|www\.gutenberg|internet archive|digitized by|transcriber's note)",
    re.IGNORECASE,
)


@dataclass
class Report:
    id: str
    status: Literal["ok", "small", "fail"]
    works: int
    words: int
    chunks: int
    warnings: list[str] = field(default_factory=list)


def validate(meta: dict, chunks: list[Chunk], min_words: int = 15000) -> Report:
    """Validate a persona library for empty content, boilerplate leaks, and size threshold."""
    pid = str(meta.get("id", "unknown"))
    works = len(meta.get("works", []))
    words = int(meta.get("words", 0))
    count = len(chunks)
    warnings: list[str] = []

    if works == 0 or count == 0 or words == 0:
        warnings.append("Zero works or chunks built")
        return Report(id=pid, status="fail", works=works, words=words, chunks=count, warnings=warnings)

    leak_hits = 0
    for idx, ch in enumerate(chunks):
        m = _LEAK_RE.search(ch.text)
        if m:
            leak_hits += 1
            if leak_hits <= 3:
                warnings.append(f"Boilerplate leak '{m.group(1)}' in chunk {idx} ({ch.section})")

    if leak_hits > 0:
        if leak_hits > 3:
            warnings.append(f"...and {leak_hits - 3} more leak matches")
        return Report(id=pid, status="fail", works=works, words=words, chunks=count, warnings=warnings)

    if words < min_words:
        warnings.append(f"Small library ({words} words < {min_words})")
        return Report(id=pid, status="small", works=works, words=words, chunks=count, warnings=warnings)

    return Report(id=pid, status="ok", works=works, words=words, chunks=count, warnings=warnings)


def validate_library_dir(lib_dir: Path, min_words: int = 15000) -> Report:
    meta = json.loads((lib_dir / "meta.json").read_text(encoding="utf-8"))
    raw_chunks = json.loads(
        gzip.decompress((lib_dir / "chunks.json.gz").read_bytes()).decode("utf-8")
    )
    chunks = [
        Chunk(
            work_idx=int(r["w"]),
            section=str(r["s"]),
            text=str(r["t"]),
            orig_text=str(r["orig"]) if r.get("orig") else None,
        )
        for r in raw_chunks
    ]
    return validate(meta, chunks, min_words=min_words)
