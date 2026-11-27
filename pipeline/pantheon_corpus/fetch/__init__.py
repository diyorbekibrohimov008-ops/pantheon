from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from pantheon_corpus.fetch.archive import fetch_archive
from pantheon_corpus.fetch.founders import fetch_founders
from pantheon_corpus.fetch.gutenberg import fetch_gutenberg
from pantheon_corpus.fetch.http import Http
from pantheon_corpus.fetch.millercenter import fetch_millercenter
from pantheon_corpus.fetch.perseus import fetch_perseus
from pantheon_corpus.fetch.private import fetch_private
from pantheon_corpus.fetch.web import fetch_index, fetch_url
from pantheon_corpus.fetch.wikisource import fetch_wikisource
from pantheon_corpus.manifest import Manifest, Work


class CatalogMismatch(Exception):
    """Raised when an upstream catalog entry does not match the manifest author."""


@dataclass
class RawDoc:
    work: Work
    title: str
    text: str
    kind: Literal["gutenberg", "ocr", "plain"]
    url: str | None = None


def fetch_work(
    work: Work,
    m: Manifest,
    http: Http,
    private_root: Path | None = None,
) -> list[RawDoc]:
    """Fetch raw documents for a single work by dispatching on work.source."""
    src = work.source
    if src == "gutenberg":
        return fetch_gutenberg(work, m, http)
    if src == "archive":
        return fetch_archive(work, http)
    if src == "wikisource":
        return fetch_wikisource(work, http)
    if src == "perseus":
        return fetch_perseus(work, http)
    if src == "url":
        return fetch_url(work, http)
    if src == "index":
        return fetch_index(work, http)
    if src == "millercenter":
        return fetch_millercenter(work, http)
    if src == "founders":
        return fetch_founders(work, m, http)
    if src == "private":
        return fetch_private(work, m, private_root=private_root)
    raise ValueError(f"Unsupported work source: {src}")
