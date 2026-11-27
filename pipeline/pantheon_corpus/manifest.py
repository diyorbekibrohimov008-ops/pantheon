from __future__ import annotations

from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field


WorkType = Literal[
    "book",
    "essay",
    "letters",
    "speech",
    "notebook",
    "play",
    "poem",
    "paper",
    "dialogue",
]

WorkSource = Literal[
    "gutenberg",
    "archive",
    "wikisource",
    "perseus",
    "url",
    "index",
    "millercenter",
    "founders",
    "private",
]

WorkFormat = Literal["txt", "html", "pdf", "tei", "epub"]


class Work(BaseModel):
    """A single source entry belonging strictly to the manifest persona."""

    title: str
    type: WorkType
    source: WorkSource
    ref: str
    lang: str = "en"
    original_title: str | None = None
    wikisource_lang: str | None = None
    translator: str | None = None
    year: int | None = None
    format: WorkFormat | None = None
    link_pattern: str | None = None
    president: str | None = None
    max_words: int | None = None
    note: str | None = None


class Manifest(BaseModel):
    """Per-persona source manifest defining only works written by that person."""

    id: str
    name: str
    author_dates: tuple[int, int | None]
    works: list[Work]
    aliases_in_catalog: list[str] = Field(default_factory=list)


def load_manifest(path: Path) -> Manifest:
    """Load a persona manifest YAML and verify its id matches the filename stem."""
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    manifest = Manifest.model_validate(raw)
    if manifest.id != path.stem:
        raise ValueError(
            f"Manifest id '{manifest.id}' does not match filename stem '{path.stem}'"
        )
    return manifest


def load_all(directory: Path) -> list[Manifest]:
    """Load all *.yaml manifests in a directory, sorted by manifest id."""
    if not directory.exists():
        return []
    manifests = [load_manifest(p) for p in sorted(directory.glob("*.yaml"))]
    return sorted(manifests, key=lambda m: m.id)
