from __future__ import annotations

import json
from typing import TYPE_CHECKING
from urllib.parse import quote

from bs4 import BeautifulSoup

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.fetch.http import Http
    from pantheon_corpus.manifest import Work

WIKISOURCE_API_TEMPLATE = (
    "https://{sub}.wikisource.org/w/api.php"
    "?action=parse&page={page}&prop=text|links&format=json&redirects=1"
)


def _extract_html_text(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup.select(
        ".ws-noexport, .noprint, .mw-editsection, sup.reference, .headerContainer, .footertemplate, table.ambox, .navbox, .toc"
    ):
        tag.decompose()
    lines = [
        line.strip()
        for line in soup.get_text("\n").splitlines()
        if line.strip()
    ]
    return "\n\n".join(lines)


def _fetch_page(page: str, http: Http, sub: str = "en") -> tuple[str, list[str]]:
    url = WIKISOURCE_API_TEMPLATE.format(sub=sub, page=quote(page, safe="/:_"))
    payload = json.loads(http.get_text(url))
    parse = payload.get("parse") or {}
    html = (parse.get("text") or {}).get("*", "")
    links = [
        lnk.get("*", "")
        for lnk in parse.get("links", [])
        if lnk.get("ns", 0) == 0 and lnk.get("exists") is not None
    ]
    return _extract_html_text(html), links


def fetch_wikisource(work: Work, http: Http) -> list[RawDoc]:
    from pantheon_corpus.fetch import RawDoc

    sub = (work.wikisource_lang or work.lang or "en").strip().lower()
    root = work.ref.strip().replace(" ", "_")
    root_text, links = _fetch_page(root, http, sub=sub)
    prefix = f"{root.replace('_', ' ')}/"
    subpages: list[str] = []
    seen: set[str] = set()
    for lnk in links:
        if lnk.startswith(prefix) and lnk not in seen:
            seen.add(lnk)
            subpages.append(lnk)

    docs: list[RawDoc] = []
    words_so_far = 0
    if subpages:
        for idx, subpage in enumerate(subpages, start=1):
            try:
                text, _ = _fetch_page(subpage.replace(" ", "_"), http, sub=sub)
            except Exception:
                continue
            if text.strip():
                label = subpage.split("/", 1)[-1].replace("_", " ")
                docs.append(
                    RawDoc(
                        work=work,
                        title=f"{work.title} — {label}",
                        text=f"SECTION {label}\n\n{text}",
                        kind="plain",
                        url=f"https://{sub}.wikisource.org/wiki/{quote(subpage.replace(' ', '_'))}",
                    )
                )
                words_so_far += max(len(text.split()), len(text) // 3)
            if (work.max_words and words_so_far >= work.max_words) or idx >= 200:
                break
    if not docs and root_text.strip():
        docs.append(
            RawDoc(
                work=work,
                title=work.title,
                text=root_text,
                kind="plain",
                url=f"https://{sub}.wikisource.org/wiki/{quote(root)}",
            )
        )
    return docs
