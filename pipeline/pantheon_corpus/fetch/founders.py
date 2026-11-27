from __future__ import annotations

import json
from typing import TYPE_CHECKING

from bs4 import BeautifulSoup

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.fetch.http import Http
    from pantheon_corpus.manifest import Manifest, Work

FOUNDERS_DOC_API = "https://founders.archives.gov/API/docdata/{doc_id}"


def fetch_founders(work: Work, manifest: Manifest, http: Http) -> list[RawDoc]:
    """Fetch Founders Online documents, keeping only the author's body text."""
    from pantheon_corpus.fetch import RawDoc

    ref = work.ref.strip()
    doc_ids = [d.strip() for d in ref.split(",") if d.strip()]
    docs: list[RawDoc] = []
    for doc_id in doc_ids:
        url = doc_id if doc_id.startswith("http") else FOUNDERS_DOC_API.format(doc_id=doc_id)
        try:
            payload = json.loads(http.get_text(url))
        except Exception:
            continue
        body_html = payload.get("body") or payload.get("text") or ""
        if not body_html:
            continue
        soup = BeautifulSoup(str(body_html), "html.parser")
        for note in soup.select(".editorial-note, .note, .footnote"):
            note.decompose()
        text = "\n\n".join(
            line.strip() for line in soup.get_text("\n").splitlines() if line.strip()
        )
        if text:
            title = str(payload.get("title") or work.title)
            docs.append(
                RawDoc(
                    work=work,
                    title=title,
                    text=f"LETTER {title}\n\n{text}",
                    kind="plain",
                    url=url,
                )
            )
    return docs
