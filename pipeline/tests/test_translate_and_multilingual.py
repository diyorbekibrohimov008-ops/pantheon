from __future__ import annotations

import gzip
import json
from pathlib import Path

import numpy as np
import pytest

from pantheon_corpus.chunk import Chunk, chunk_sections
from pantheon_corpus.clean import Section
from pantheon_corpus.fetch.gutenberg import fetch_gutenberg
from pantheon_corpus.fetch.wikisource import fetch_wikisource
from pantheon_corpus.manifest import Manifest, Work
from pantheon_corpus.translate import OllamaTranslator, is_translation_valid
from pantheon_corpus.validate import validate_library_dir
from pantheon_corpus.write import write_library


class FakeHttp:
    def __init__(self, routes: dict[str, bytes | str]):
        self.routes = routes
        self.requested: list[str] = []

    def get(self, url: str) -> bytes:
        self.requested.append(url)
        val = self.routes[url]
        return val.encode("utf-8") if isinstance(val, str) else val

    def get_text(self, url: str) -> str:
        return self.get(url).decode("utf-8")


def test_manifest_supports_lang_original_title_wikisource_lang_and_epub():
    w = Work(
        title="The Virtuous City",
        original_title="آراء أهل المدينة الفاضلة",
        type="book",
        source="wikisource",
        ref="آراء_أهل_المدينة_الفاضلة",
        lang="ar",
        wikisource_lang="ar",
        format="epub",
    )
    assert w.lang == "ar"
    assert w.original_title == "آراء أهل المدينة الفاضلة"
    assert w.wikisource_lang == "ar"
    assert w.format == "epub"


def test_wikisource_routes_to_language_subdomain():
    work = Work(
        title="Han Feizi",
        type="book",
        source="wikisource",
        ref="韓非子",
        lang="zh",
    )
    expected_url = (
        "https://zh.wikisource.org/w/api.php"
        "?action=parse&page=%E9%9F%93%E9%9D%9E%E5%AD%90&prop=text|links&format=json&redirects=1"
    )
    payload = json.dumps({"parse": {"text": {"*": "<p>法不阿貴，繩不撓曲。</p>"}, "links": []}})
    http = FakeHttp({expected_url: payload})
    docs = fetch_wikisource(work, http)
    assert len(docs) == 1
    assert "法不阿貴" in docs[0].text
    assert http.requested[0].startswith("https://zh.wikisource.org/")


def test_gutenberg_accepts_matching_non_english_lang():
    csv_data = (
        "Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves\n"
        '99999,Text,2020-01-01,"Das Schloss",de,"Kafka, Franz, 1883-1924",Fiction,PT,\n'
    )
    manifest = Manifest(
        id="kafka",
        name="Franz Kafka",
        author_dates=(1883, 1924),
        works=[],
    )
    work = Work(
        title="The Castle",
        type="book",
        source="gutenberg",
        ref="99999",
        lang="de",
    )
    http = FakeHttp(
        {
            "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv": csv_data,
            "https://www.gutenberg.org/cache/epub/99999/pg99999.txt": "Es war spät abends als K. ankam.",
        }
    )
    docs = fetch_gutenberg(work, manifest, http)
    assert len(docs) == 1
    assert "Es war spät abends" in docs[0].text


def test_chunk_sections_handles_cjk_and_arabic_punctuation():
    # Spaceless Chinese text equivalent to ~450 words (> max_words=240)
    cjk_sentence = "法不阿貴繩不撓曲法之所加智者弗能辭勇者弗敢爭。"
    cjk_text = cjk_sentence * 50  # ~1200 chars -> ~550 word-equivalents
    chunks = chunk_sections([Section(label="Chapter 1", text=cjk_text)], work_idx=0, target=200, min_words=40, max_words=250, overlap=0)
    assert len(chunks) >= 2
    assert all(len(c.text) <= 800 for c in chunks)

    ar_text = " ".join(["المدينة الفاضلة تشبه البدن التام الصحيح الذي تتعاون أعضاؤه كلها؟"] * 45)
    ar_chunks = chunk_sections([Section(label="Part 1", text=ar_text)], work_idx=0, target=180, min_words=40, max_words=240, overlap=0)
    assert len(ar_chunks) >= 2


def test_translator_caches_rejects_passthrough_falls_back_for_uzbek_and_unloads(tmp_path: Path):
    calls: list[tuple[str, str]] = []
    unloaded: list[str] = []

    def fake_chat(model: str, prompt: str, *, disable_thinking: bool = False) -> str:
        calls.append((model, prompt))
        if "PASS_THROUGH_TEST" in prompt:
            return "Мудрость правителя заключается в справедливости PASS_THROUGH_TEST."
        if "UZBEK_SAMPLE" in prompt:
            if model == "translategemma:4b":
                # Simulate garbled/untranslated Uzbek output from primary model
                return "Адолат давлатнинг асосидир UZBEK_SAMPLE."
            return "Justice is the foundation of the state and the endurance of good governance."
        return "The wisdom of a ruler lies in justice and disciplined counsel."

    def fake_unload(model: str) -> None:
        unloaded.append(model)

    tr = OllamaTranslator(
        cache_dir=tmp_path / "cache",
        chat_fn=fake_chat,
        unload_fn=fake_unload,
    )

    # 1. Valid Russian translation + cache hit on second call
    ru_chunk = Chunk(work_idx=0, section="Ch 1", text="Мудрость правителя заключается в справедливости и совете.")
    out1 = tr.translate_chunks([ru_chunk], lang="ru", work_title="Institutes")
    assert len(out1) == 1
    assert out1[0].text == "The wisdom of a ruler lies in justice and disciplined counsel."
    assert out1[0].orig_text == ru_chunk.text
    calls_after_first = len(calls)

    out2 = tr.translate_chunks([ru_chunk], lang="ru", work_title="Institutes")
    assert len(calls) == calls_after_first  # Disk cache hit
    assert out2[0].text == out1[0].text

    # 2. Validation rejects non-Latin pass-through
    assert not is_translation_valid("Мудрость правителя заключается в справедливости.", "Мудрость правителя заключается в справедливости.", "ru")
    assert is_translation_valid("Мудрость правителя заключается в справедливости.", "The wisdom of a ruler lies in justice.", "ru")

    # 3. Uzbek routes directly to fallback model (verified stronger on Uzbek/Chagatai)
    uz_chunk = Chunk(work_idx=0, section="Ch 1", text="Адолат давлатнинг асосидир UZBEK_SAMPLE.")
    uz_out = tr.translate_chunks([uz_chunk], lang="uz", work_title="Mahbub ul-Qulub")
    assert len(uz_out) == 1
    assert "Justice is the foundation" in uz_out[0].text
    assert uz_out[0].orig_text == uz_chunk.text

    # 4. Unload touches every model used
    tr.unload_all()
    assert "translategemma:4b" in unloaded
    assert tr.fallback_model in unloaded


def test_write_library_and_validate_preserve_orig_and_lang(tmp_path: Path):
    m = Manifest(id="al-farobiy", name="Al-Farobiy", author_dates=(872, 950), works=[])
    w = Work(
        title="The Virtuous City",
        original_title="آراء أهل المدينة الفاضلة",
        type="book",
        source="wikisource",
        ref="test",
        lang="ar",
    )
    chunks = [
        Chunk(
            work_idx=0,
            section="Chapter 1",
            text="The virtuous city resembles a healthy body whose limbs cooperate to preserve life.",
            orig_text="المدينة الفاضلة تشبه البدن التام الصحيح الذي تتعاون أعضاؤه كلها على تتميم حياة الحيوان.",
        )
    ]
    vecs = np.ones((1, 384), dtype=np.float32)
    meta = write_library(tmp_path, m, [w], chunks, vecs)
    assert meta["works"][0]["lang"] == "ar"
    assert meta["works"][0]["originalTitle"] == "آراء أهل المدينة الفاضلة"

    raw_chunks = json.loads(gzip.decompress((tmp_path / "al-farobiy" / "chunks.json.gz").read_bytes()).decode("utf-8"))
    assert raw_chunks[0]["orig"] == chunks[0].orig_text

    rep = validate_library_dir(tmp_path / "al-farobiy", min_words=5)
    assert rep.status == "ok"
