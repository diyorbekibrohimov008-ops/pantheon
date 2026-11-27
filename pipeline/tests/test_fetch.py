from pathlib import Path
import pytest
from pypdf import PdfWriter

from pantheon_corpus.manifest import Manifest, Work
from pantheon_corpus.fetch import fetch_work, CatalogMismatch
from pantheon_corpus.fetch.http import Http

FIXTURES = Path(__file__).parent / "fixtures"


class FakeHttp(Http):
    def __init__(self, tmp_path: Path, routes: dict[str, bytes]) -> None:
        super().__init__(cache_dir=tmp_path / "cache", min_interval={})
        self.routes = routes
        self.calls: list[str] = []

    def _fetch_bytes(self, url: str) -> bytes:
        self.calls.append(url)
        if url not in self.routes:
            raise FileNotFoundError(url)
        return self.routes[url]


def _make_pdf(path: Path, text_note: str = "") -> None:
    # Minimal blank PDF (1 page) or use raw PDF stream with text
    raw = (
        "%PDF-1.4\n"
        "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
        "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        "/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n"
        f"4 0 obj << /Length {len(text_note) + 44} >> stream\n"
        f"BT /F1 12 Tf 72 720 Td ({text_note}) Tj ET\n"
        "endstream\nendobj\n"
        "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n"
        "xref\n0 6\n0000000000 65535 f \n"
        "0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n"
        "0000000241 00000 n \n0000000340 00000 n \n"
        "trailer << /Size 6 /Root 1 0 R >>\nstartxref\n410\n%%EOF\n"
    )
    path.write_bytes(raw.encode("latin-1"))


def test_gutenberg_catalog_mismatch_raises(tmp_path: Path) -> None:
    m = Manifest(
        id="churchill",
        name="Winston Churchill",
        author_dates=(1874, 1965),
        aliases_in_catalog=["Churchill, Winston"],
        works=[Work(title="Coniston", type="book", source="gutenberg", ref="54943")],
    )
    http = FakeHttp(
        tmp_path,
        {
            "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv": (
                FIXTURES / "pg_catalog.csv"
            ).read_bytes(),
        },
    )
    with pytest.raises(CatalogMismatch):
        fetch_work(m.works[0], m, http)


def test_gutenberg_ok(tmp_path: Path) -> None:
    m = Manifest(
        id="machiavelli",
        name="Niccolò Machiavelli",
        author_dates=(1469, 1527),
        aliases_in_catalog=["Machiavelli, Niccolò"],
        works=[Work(title="The Prince", type="book", source="gutenberg", ref="1232")],
    )
    http = FakeHttp(
        tmp_path,
        {
            "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv": (
                FIXTURES / "pg_catalog.csv"
            ).read_bytes(),
            "https://www.gutenberg.org/cache/epub/1232/pg1232.txt": (
                FIXTURES / "pg1232.txt"
            ).read_bytes(),
        },
    )
    docs = fetch_work(m.works[0], m, http)
    assert len(docs) == 1
    assert docs[0].kind == "gutenberg"
    assert "All states, all powers" in docs[0].text


def test_index_collects_matching_links(tmp_path: Path) -> None:
    m = Manifest(
        id="paul-graham",
        name="Paul Graham",
        author_dates=(1964, None),
        works=[
            Work(
                title="Essays",
                type="essay",
                source="index",
                ref="https://paulgraham.com/articles.html",
                link_pattern=r"^[a-z0-9]+\.html$",
            )
        ],
    )
    essay_bytes = (FIXTURES / "pgraham_greatwork.html").read_bytes()
    http = FakeHttp(
        tmp_path,
        {
            "https://paulgraham.com/articles.html": (FIXTURES / "pgraham_articles.html").read_bytes(),
            "https://paulgraham.com/greatwork.html": essay_bytes,
            "https://paulgraham.com/superlinear.html": b"<html><head><title>Superlinear</title></head><body><article>Return curves compound exponentially across careers.</article></body></html>",
            "https://paulgraham.com/read.html": b"<html><head><title>The Need to Read</title></head><body><article>Reading well trains judgment in writing and thought.</article></body></html>",
        },
    )
    docs = fetch_work(m.works[0], m, http)
    assert len(docs) >= 3
    assert all(d.url and d.url.startswith("https://paulgraham.com/") for d in docs)
    assert any("compound exponentially" in d.text for d in docs)


def test_private_reads_txt_and_pdf(tmp_path: Path) -> None:
    priv = tmp_path / "private" / "turing"
    priv.mkdir(parents=True)
    (priv / "intelligence.txt").write_text(
        "I propose to consider the question, Can machines think?", encoding="utf-8"
    )
    _make_pdf(priv / "computable.pdf", "Computable numbers are finite sequences.")
    m = Manifest(
        id="turing",
        name="Alan Turing",
        author_dates=(1912, 1954),
        works=[Work(title="Private Papers", type="paper", source="private", ref="turing")],
    )
    http = FakeHttp(tmp_path, {})
    docs = fetch_work(m.works[0], m, http, private_root=tmp_path / "private")
    assert len(docs) == 2
    combined = "\n".join(d.text for d in docs)
    assert "Can machines think?" in combined
    assert "Computable numbers" in combined


def test_http_cache_hit_no_network(tmp_path: Path) -> None:
    calls = 0

    class CountingHttp(Http):
        def _fetch_bytes(self, url: str) -> bytes:
            nonlocal calls
            calls += 1
            return b"hello world"

    h = CountingHttp(cache_dir=tmp_path / "cache", min_interval={})
    first = h.get("https://example.com/a.txt")
    second = h.get("https://example.com/a.txt")
    assert first == b"hello world"
    assert second == b"hello world"
    assert calls == 1


def test_http_rate_limit(tmp_path: Path) -> None:
    now = 100.0
    slept: list[float] = []

    def fake_clock() -> float:
        return now

    def fake_sleep(dt: float) -> None:
        nonlocal now
        slept.append(dt)
        now += dt

    class FakeNetHttp(Http):
        def _fetch_bytes(self, url: str) -> bytes:
            return b"ok"

    h = FakeNetHttp(
        cache_dir=tmp_path / "cache",
        min_interval={"www.gutenberg.org": 2.0},
        clock=fake_clock,
        sleep=fake_sleep,
    )
    h.get("https://www.gutenberg.org/1.txt")
    h.get("https://www.gutenberg.org/2.txt")
    assert slept and slept[0] >= 2.0


def test_gutenberg_ignores_translator_dates() -> None:
    from pantheon_corpus.fetch.gutenberg import _dates_compatible

    assert _dates_compatible(
        "Sunzi, active 6th century B.C.; Giles, Lionel, 1875-1958 [Translator]",
        (-544, -496),
    )
    assert not _dates_compatible(
        "Churchill, Winston, 1871-1947",
        (1874, 1965),
    )


def test_html_extractor_does_not_pick_small_data_table_over_body() -> None:
    from pantheon_corpus.fetch.web import _extract_html_title_and_body

    body_text = " ".join(["The Analytical Engine weaves algebraical patterns just as the Jacquard loom weaves flowers and leaves."] * 40)
    table_cell = "Table of Bernoulli numbers computed by the Analytical Engine showing columns of operations and working variables across cycles."
    html = f"<html><head><title>Notes</title></head><body><p>{body_text}</p><table><tr><td>{table_cell}</td></tr></table></body></html>"
    _, extracted = _extract_html_title_and_body(html)
    assert "Jacquard loom" in extracted
    assert len(extracted.split()) > 400
