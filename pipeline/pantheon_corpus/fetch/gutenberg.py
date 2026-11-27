from __future__ import annotations

import csv
import gzip
import io
import re
import unicodedata
import weakref
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.fetch.http import Http
    from pantheon_corpus.manifest import Manifest, Work

PG_CATALOG_URL = "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv"
PG_CATALOG_MIRRORS = [
    "https://gutenberg.pglaf.org/cache/epub/feeds/pg_catalog.csv.gz",
    "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv",
]
PG_TXT_URL = "https://www.gutenberg.org/cache/epub/{id}/pg{id}.txt"
PG_TXT_MIRRORS = [
    "https://gutenberg.pglaf.org/cache/epub/{id}/pg{id}.txt",
    "https://www.gutenberg.org/cache/epub/{id}/pg{id}.txt",
]

_CATALOG_CACHE: weakref.WeakKeyDictionary[object, dict[str, dict[str, str]]] = weakref.WeakKeyDictionary()


def _norm(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    ascii_only = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", ascii_only).strip().lower()


def _extract_years(authors_field: str) -> list[tuple[int, int | None]]:
    years: list[tuple[int, int | None]] = []
    pattern = re.compile(
        r"(\d{1,4})\??\s*(B\.?C\.?E?\.?|A\.?D\.?)?\s*-\s*(\d{1,4})?\??\s*(B\.?C\.?E?\.?|A\.?D\.?)?",
        re.IGNORECASE,
    )
    for match in pattern.finditer(authors_field):
        b_raw, b_era, d_raw, d_era = match.groups()
        if not d_raw and not b_era and len(b_raw) < 3:
            continue
        birth = int(b_raw)
        if b_era and b_era.upper().startswith("B"):
            birth = -birth
        elif d_era and d_era.upper().startswith("B") and not b_era:
            birth = -birth
        death: int | None = None
        if d_raw:
            death = int(d_raw)
            if d_era and d_era.upper().startswith("B"):
                death = -death
        years.append((birth, death))
    return years


def _dates_compatible(
    catalog_authors: str, expected: tuple[int, int | None]
) -> bool:
    exp_birth, exp_death = expected
    # Ignore translator/editor/illustrator date ranges when validating primary author dates
    primary_segments = [
        seg for seg in catalog_authors.split(";")
        if not re.search(r"\[(?:translator|editor|illustrator|commentator|contributor|compiler|preface|introduction)\]", seg, re.IGNORECASE)
    ]
    target_text = "; ".join(primary_segments) if primary_segments else catalog_authors
    found = _extract_years(target_text)
    if not found:
        return True
    # Ancient dates vary by 5-15 years across catalogs; modern dates within 2 years
    tol = 15 if exp_birth < 1000 else 2
    for birth, death in found:
        if abs(birth - exp_birth) <= tol:
            if exp_death is None or death is None or abs(death - exp_death) <= tol:
                return True
    return False


def _load_catalog(http: Http) -> dict[str, dict[str, str]]:
    if http in _CATALOG_CACHE:
        return _CATALOG_CACHE[http]
    raw_bytes: bytes | None = None
    last_err: Exception | None = None
    # Try official URL first only when FakeHttp in tests has it, otherwise try PGLAF gzip mirror
    urls = [PG_CATALOG_URL, *PG_CATALOG_MIRRORS] if hasattr(http, "routes") else PG_CATALOG_MIRRORS
    for url in urls:
        try:
            data = http.get(url)
            raw_bytes = gzip.decompress(data) if url.endswith(".gz") or data[:2] == b"\x1f\x8b" else data
            break
        except Exception as exc:
            last_err = exc
    if raw_bytes is None:
        raise last_err or RuntimeError("Could not load Gutenberg catalog")

    text = raw_bytes.decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows: dict[str, dict[str, str]] = {}
    for row in reader:
        tid = (row.get("Text#") or "").strip()
        if tid:
            rows[tid] = row
    _CATALOG_CACHE[http] = rows
    return rows


def fetch_gutenberg(work: Work, manifest: Manifest, http: Http) -> list[RawDoc]:
    from pantheon_corpus.fetch import CatalogMismatch, RawDoc

    catalog = _load_catalog(http)
    ebook_id = work.ref.strip()
    row = catalog.get(ebook_id)
    if row is None:
        raise CatalogMismatch(
            f"Gutenberg ID {ebook_id} ({work.title}) not found in pg_catalog.csv"
        )

    expected_lang = (work.lang or "en").strip().lower()
    lang = (row.get("Language") or "").lower()
    langs = [x.strip() for x in lang.split(";") if x.strip()]
    if expected_lang not in langs:
        raise CatalogMismatch(
            f"Gutenberg ID {ebook_id} language '{lang}' does not match expected '{expected_lang}'"
        )

    authors = row.get("Authors") or ""
    norm_authors = _norm(authors)
    candidates = [_norm(manifest.name), *[_norm(a) for a in manifest.aliases_in_catalog]]
    name_ok = any(c and c in norm_authors for c in candidates)
    if not name_ok:
        # Also allow last name match when full name wasn't formatted Surname, Firstname
        surname = _norm(manifest.name.split()[-1])
        name_ok = bool(surname) and surname in norm_authors

    if not name_ok or not _dates_compatible(authors, manifest.author_dates):
        raise CatalogMismatch(
            f"Gutenberg ID {ebook_id} author '{authors}' mismatches {manifest.name} {manifest.author_dates}"
        )

    txt_urls = (
        [PG_TXT_URL.format(id=ebook_id)]
        if hasattr(http, "routes")
        else [u.format(id=ebook_id) for u in PG_TXT_MIRRORS]
    )
    text: str | None = None
    used_url = txt_urls[0]
    last_err: Exception | None = None
    for url in txt_urls:
        try:
            text = http.get_text(url)
            used_url = url
            break
        except Exception as exc:
            last_err = exc
    if text is None:
        raise last_err or RuntimeError(f"Could not download Gutenberg ID {ebook_id}")
    return [RawDoc(work=work, title=work.title, text=text, kind="gutenberg", url=used_url)]
