from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.fetch.http import Http
    from pantheon_corpus.manifest import Work


def _local_tag(tag: str) -> str:
    return tag.split("}", 1)[-1]


def fetch_perseus(work: Work, http: Http) -> list[RawDoc]:
    from pantheon_corpus.fetch import RawDoc

    ref = work.ref.strip()
    url = (
        ref
        if ref.startswith("http")
        else f"https://raw.githubusercontent.com/{ref}"
    )
    xml_text = http.get_text(url)
    root = ET.fromstring(xml_text)

    parts: list[str] = []
    body = None
    for el in root.iter():
        if _local_tag(el.tag) == "body":
            body = el
            break
    target = body if body is not None else root

    for el in target.iter():
        tag = _local_tag(el.tag)
        if tag == "head":
            head = " ".join(el.itertext()).strip()
            if head:
                parts.append(f"\n\nSECTION {head}\n")
        elif tag in ("p", "l", "quote"):
            txt = " ".join(el.itertext()).strip()
            if txt:
                parts.append(txt)

    return [
        RawDoc(
            work=work,
            title=work.title,
            text="\n\n".join(parts),
            kind="plain",
            url=url,
        )
    ]
