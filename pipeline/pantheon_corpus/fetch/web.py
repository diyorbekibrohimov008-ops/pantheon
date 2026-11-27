from __future__ import annotations

import io
import re
from typing import TYPE_CHECKING
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
from pypdf import PdfReader

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.fetch.http import Http
    from pantheon_corpus.manifest import Work


def _extract_pdf_text(data: bytes) -> str:
    reader = PdfReader(io.BytesIO(data))
    pages: list[str] = []
    for page in reader.pages:
        txt = page.extract_text() or ""
        if txt.strip():
            pages.append(txt.strip())
    return "\n\n".join(pages)


def _extract_html_title_and_body(html: str) -> tuple[str | None, str]:
    soup = BeautifulSoup(html, "html.parser")
    title = soup.title.get_text(" ", strip=True) if soup.title else None
    for tag in soup(["script", "style", "noscript", "nav", "footer", "aside"]):
        tag.decompose()

    # Prefer <article> or <main>, else largest <td> (only for table-layout pages), else <body>
    container = soup.find("article") or soup.find("main")
    if container is None:
        body_root = soup.body or soup
        body_len = len(body_root.get_text(" ", strip=True))
        tds = soup.find_all("td")
        if tds:
            best = max(tds, key=lambda td: len(td.get_text(" ", strip=True)))
            best_len = len(best.get_text(" ", strip=True))
            if best_len > 120 and best_len >= body_len * 0.35:
                container = best
    if container is None:
        container = soup.body or soup

    lines = [
        line.strip()
        for line in container.get_text("\n").splitlines()
        if line.strip()
    ]
    return title, "\n\n".join(lines)


def _fetch_single(url: str, work: Work, http: Http, fallback_title: str) -> RawDoc | None:
    from pantheon_corpus.fetch import RawDoc

    if not http.can_fetch(url):
        return None
    raw = http.get(url)
    is_pdf = work.format == "pdf" or url.lower().split("?")[0].endswith(".pdf") or raw[:5] == b"%PDF-"
    if is_pdf:
        text = _extract_pdf_text(raw)
        return RawDoc(work=work, title=fallback_title, text=text, kind="plain", url=url)

    decoded = raw.decode("utf-8", errors="replace")
    is_txt = work.format == "txt" or url.lower().split("?")[0].endswith(".txt")
    if is_txt:
        return RawDoc(work=work, title=fallback_title, text=decoded, kind="plain", url=url)

    title, body = _extract_html_title_and_body(decoded)
    return RawDoc(
        work=work,
        title=title or fallback_title,
        text=body,
        kind="plain",
        url=url,
    )


def fetch_url(work: Work, http: Http) -> list[RawDoc]:
    doc = _fetch_single(work.ref.strip(), work, http, work.title)
    return [doc] if doc and doc.text.strip() else []


def fetch_index(work: Work, http: Http) -> list[RawDoc]:
    index_url = work.ref.strip()
    if not http.can_fetch(index_url):
        return []
    html = http.get_text(index_url)
    soup = BeautifulSoup(html, "html.parser")
    base_host = urlparse(index_url).netloc.lower()
    pattern = re.compile(work.link_pattern) if work.link_pattern else None

    links: list[tuple[str, str]] = []
    seen: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        if not href or href.startswith("#") or href.startswith("mailto:"):
            continue
        full = urljoin(index_url, href).split("#")[0]
        parsed = urlparse(full)
        if parsed.scheme not in ("http", "https"):
            continue
        if parsed.netloc.lower() != base_host:
            continue
        if pattern and not (pattern.search(href) or pattern.search(parsed.path)):
            continue
        if full == index_url or full in seen:
            continue
        seen.add(full)
        label = a.get_text(" ", strip=True) or work.title
        links.append((full, label))

    docs: list[RawDoc] = []
    word_budget = work.max_words
    words_so_far = 0
    for url, label in links:
        try:
            doc = _fetch_single(url, work, http, label)
        except Exception:
            continue
        if doc and doc.text.strip():
            docs.append(doc)
            words_so_far += len(doc.text.split())
            if word_budget and words_so_far >= word_budget:
                break
    return docs
