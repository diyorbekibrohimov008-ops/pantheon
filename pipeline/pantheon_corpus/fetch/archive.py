from __future__ import annotations

import json
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.fetch.http import Http
    from pantheon_corpus.manifest import Work

IA_DJVU_URL = "https://archive.org/download/{id}/{id}_djvu.txt"
IA_META_URL = "https://archive.org/metadata/{id}"


def fetch_archive(work: Work, http: Http) -> list[RawDoc]:
    from pantheon_corpus.fetch import RawDoc

    identifier = work.ref.strip()
    url = IA_DJVU_URL.format(id=identifier)
    try:
        text = http.get_text(url)
    except Exception:
        meta_raw = http.get_text(IA_META_URL.format(id=identifier))
        meta = json.loads(meta_raw)
        txt_files = [
            f["name"]
            for f in meta.get("files", [])
            if str(f.get("name", "")).endswith("_djvu.txt")
        ]
        if not txt_files:
            txt_files = [
                f["name"]
                for f in meta.get("files", [])
                if str(f.get("name", "")).endswith(".txt")
            ]
        if not txt_files:
            raise
        url = f"https://archive.org/download/{identifier}/{txt_files[0]}"
        text = http.get_text(url)
    head = text.lstrip()[:200].lower()
    if head.startswith("<!doctype html") or head.startswith("<html"):
        raise RuntimeError(f"Archive item '{identifier}' returned HTML (restricted/borrow-only)")
    return [RawDoc(work=work, title=work.title, text=text, kind="ocr", url=url)]
