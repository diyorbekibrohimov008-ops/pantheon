import base64
import gzip
import json
from pathlib import Path
import numpy as np

from pantheon_corpus.chunk import Chunk
from pantheon_corpus.manifest import Manifest, Work
from pantheon_corpus.write import write_library, write_router, write_index
from pantheon_corpus.embed import quantize


class FakeEmbedder:
    def encode(self, texts: list[str]) -> np.ndarray:
        out = np.zeros((len(texts), 384), dtype=np.float32)
        for i, t in enumerate(texts):
            rng = np.random.default_rng(abs(hash(t)) % (2**32))
            v = rng.normal(size=384).astype(np.float32)
            v /= np.linalg.norm(v) + 1e-12
            out[i] = v
        return out


def test_writes_three_files(tmp_path: Path) -> None:
    m = Manifest(
        id="seneca",
        name="Seneca",
        author_dates=(-4, 65),
        works=[Work(title="Moral Letters", type="letters", source="wikisource", ref="Moral_letters_to_Lucilius")],
    )
    chunks = [Chunk(work_idx=0, section=f"Letter {i}", text=f"Text of letter {i} with wisdom.") for i in range(5)]
    vecs = FakeEmbedder().encode([c.text for c in chunks])
    meta = write_library(tmp_path, m, m.works, chunks, vecs)

    lib_dir = tmp_path / "seneca"
    assert (lib_dir / "meta.json").is_file()
    assert (lib_dir / "chunks.json.gz").is_file()
    assert (lib_dir / "vectors.bin").is_file()
    assert meta["count"] == 5
    assert meta["dim"] == 384


def test_vectors_roundtrip(tmp_path: Path) -> None:
    rng = np.random.default_rng(42)
    a = rng.normal(size=(10, 384)).astype(np.float32)
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    q = rng.normal(size=384).astype(np.float32)
    q /= np.linalg.norm(q)

    qa = quantize(a)
    assert qa.dtype == np.int8
    dequant = qa.astype(np.float32) / 127.0
    float_dots = a @ q
    quant_dots = dequant @ q
    assert float(np.max(np.abs(float_dots - quant_dots))) < 0.02


def test_chunks_order_matches_vectors(tmp_path: Path) -> None:
    m = Manifest(
        id="machiavelli",
        name="Niccolò Machiavelli",
        author_dates=(1469, 1527),
        works=[Work(title="The Prince", type="book", source="gutenberg", ref="1232")],
    )
    chunks = [
        Chunk(work_idx=0, section="Ch I", text="First unique chunk text alpha."),
        Chunk(work_idx=0, section="Ch II", text="Second unique chunk text beta."),
        Chunk(work_idx=0, section="Ch III", text="Third unique chunk text gamma."),
    ]
    vecs = FakeEmbedder().encode([c.text for c in chunks])
    write_library(tmp_path, m, m.works, chunks, vecs)

    lib_dir = tmp_path / "machiavelli"
    stored_chunks = json.loads(gzip.decompress((lib_dir / "chunks.json.gz").read_bytes()).decode("utf-8"))
    raw_vecs = np.frombuffer((lib_dir / "vectors.bin").read_bytes(), dtype=np.int8).reshape(-1, 384)
    assert len(stored_chunks) == len(raw_vecs) == 3
    for idx, ch in enumerate(chunks):
        assert stored_chunks[idx]["t"] == ch.text
        expected_q = quantize(vecs[idx : idx + 1])[0]
        assert np.array_equal(raw_vecs[idx], expected_q)


def test_router_samples_capped_at_64(tmp_path: Path) -> None:
    emb = FakeEmbedder()
    prof = emb.encode(["Machiavelli power politics"])[0]
    samples = emb.encode([f"Chunk number {i} on states and princes" for i in range(100)])
    router = write_router(tmp_path, {"machiavelli": (prof, samples)})
    entry = router["personas"]["machiavelli"]
    assert entry["n"] == 64
    decoded = base64.b64decode(entry["samples"])
    arr = np.frombuffer(decoded, dtype=np.int8).reshape(-1, 384)
    assert arr.shape == (64, 384)

    # Also write index and verify structure
    (tmp_path / "machiavelli").mkdir()
    (tmp_path / "machiavelli" / "meta.json").write_text('{"words": 5000}', encoding="utf-8")
    (tmp_path / "machiavelli" / "chunks.json.gz").write_bytes(b"abc")
    (tmp_path / "machiavelli" / "vectors.bin").write_bytes(b"def")
    idx = write_index(tmp_path, tmp_path / "router.json", {"machiavelli": "small"})
    assert idx["personas"]["machiavelli"]["status"] == "small"
    assert len(idx["personas"]["machiavelli"]["version"]) == 12
