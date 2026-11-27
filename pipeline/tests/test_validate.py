import gzip
import json
from pathlib import Path
import numpy as np

from pantheon_corpus.chunk import Chunk
from pantheon_corpus.manifest import Manifest, Work
from pantheon_corpus.validate import validate
from pantheon_corpus.write import write_library, write_router, write_index


def test_leak_fails() -> None:
    meta = {"id": "machiavelli", "words": 20000, "count": 1, "works": [{"title": "The Prince"}]}
    chunks = [Chunk(work_idx=0, section="Ch I", text="Text from Project Gutenberg archive edition.")]
    rep = validate(meta, chunks)
    assert rep.status == "fail"
    assert any("leak" in w.lower() or "gutenberg" in w.lower() for w in rep.warnings)


def test_small_flag() -> None:
    meta = {"id": "sun-tzu", "words": 10000, "count": 40, "works": [{"title": "Art of War"}]}
    chunks = [Chunk(work_idx=0, section="I", text="All warfare is based on deception.")]
    rep = validate(meta, chunks)
    assert rep.status == "small"


def test_ok() -> None:
    meta = {"id": "seneca", "words": 50000, "count": 170, "works": [{"title": "Moral Letters"}]}
    chunks = [Chunk(work_idx=0, section="Letter 1", text="Hold every hour in your grasp.")]
    rep = validate(meta, chunks)
    assert rep.status == "ok"


def test_index_json_versions_change_when_chunks_change(tmp_path: Path) -> None:
    m = Manifest(
        id="seneca",
        name="Seneca",
        author_dates=(-4, 65),
        works=[Work(title="Letters", type="letters", source="wikisource", ref="Moral_letters_to_Lucilius")],
    )
    vecs = np.zeros((1, 384), dtype=np.float32)
    vecs[0, 0] = 1.0
    write_library(tmp_path, m, m.works, [Chunk(0, "L1", "Original passage text here.")], vecs)
    write_router(tmp_path, {"seneca": (vecs[0], vecs)})
    idx1 = write_index(tmp_path, tmp_path / "router.json", {"seneca": "ok"})

    write_library(tmp_path, m, m.works, [Chunk(0, "L1", "Modified passage text here.")], vecs)
    idx2 = write_index(tmp_path, tmp_path / "router.json", {"seneca": "ok"})

    assert idx1["personas"]["seneca"]["version"] != idx2["personas"]["seneca"]["version"]
