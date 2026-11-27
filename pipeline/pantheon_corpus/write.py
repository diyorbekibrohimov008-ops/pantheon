from __future__ import annotations

import base64
import gzip
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from pantheon_corpus.chunk import Chunk
from pantheon_corpus.embed import quantize
from pantheon_corpus.manifest import Manifest, Work


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def write_library(
    out: Path,
    m: Manifest,
    works: list[Work],
    chunks: list[Chunk],
    vecs: np.ndarray,
) -> dict:
    """Write isolated per-persona library files: meta.json, chunks.json.gz, vectors.bin."""
    if len(chunks) != len(vecs):
        raise ValueError(
            f"Chunk count ({len(chunks)}) does not match vector count ({len(vecs)})"
        )
    lib_dir = Path(out) / m.id
    lib_dir.mkdir(parents=True, exist_ok=True)

    total_words = sum(len(c.text.split()) for c in chunks)
    meta = {
        "id": m.id,
        "model": "bge-small-en-v1.5",
        "dim": 384,
        "count": len(chunks),
        "words": total_words,
        "works": [
            {
                "idx": idx,
                "title": w.title,
                "type": w.type,
                "translator": w.translator,
                "year": w.year,
                "source": w.source,
                **({"lang": w.lang} if w.lang and w.lang != "en" else {}),
                **({"originalTitle": w.original_title} if w.original_title else {}),
            }
            for idx, w in enumerate(works)
        ],
        "builtAt": _utc_now_iso(),
    }

    (lib_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    chunk_rows = [
        (
            {"w": c.work_idx, "s": c.section, "t": c.text, "orig": c.orig_text}
            if c.orig_text
            else {"w": c.work_idx, "s": c.section, "t": c.text}
        )
        for c in chunks
    ]
    raw_json = json.dumps(chunk_rows, ensure_ascii=False).encode("utf-8")
    (lib_dir / "chunks.json.gz").write_bytes(gzip.compress(raw_json, mtime=0))

    qvecs = (
        quantize(vecs)
        if len(vecs) > 0
        else np.zeros((0, 384), dtype=np.int8)
    )
    (lib_dir / "vectors.bin").write_bytes(qvecs.tobytes())
    return meta


def _select_representative_samples(
    chunk_vecs: np.ndarray, k_max: int = 64
) -> np.ndarray:
    n = len(chunk_vecs)
    if n == 0:
        return np.zeros((0, 384), dtype=np.float32)
    if n <= k_max:
        return chunk_vecs.astype(np.float32)

    # Normalize safely
    norms = np.linalg.norm(chunk_vecs, axis=1, keepdims=True)
    x = chunk_vecs / np.maximum(norms, 1e-12)

    # Evenly spaced deterministic seed centroids, then 10 Lloyd iterations
    seed_idx = np.linspace(0, n - 1, k_max, dtype=int)
    centroids = x[seed_idx].copy()

    for _ in range(10):
        sims = x @ centroids.T
        labels = np.argmax(sims, axis=1)
        new_centroids = centroids.copy()
        for c in range(k_max):
            mask = labels == c
            if np.any(mask):
                mean = x[mask].mean(axis=0)
                norm = np.linalg.norm(mean)
                if norm > 1e-12:
                    new_centroids[c] = mean / norm
        centroids = new_centroids

    # Nearest actual chunk vector to each centroid, avoiding duplicates
    chosen: list[int] = []
    chosen_set: set[int] = set()
    sims_to_centroids = x @ centroids.T
    for c in range(k_max):
        order = np.argsort(-sims_to_centroids[:, c])
        for idx in order:
            ii = int(idx)
            if ii not in chosen_set:
                chosen.append(ii)
                chosen_set.add(ii)
                break

    return chunk_vecs[chosen].astype(np.float32)


def write_router(
    out: Path, entries: dict[str, tuple[np.ndarray, np.ndarray]]
) -> dict:
    """Write router.json containing profile vectors and up to 64 sample vectors per persona."""
    out_dir = Path(out)
    out_dir.mkdir(parents=True, exist_ok=True)

    personas_data: dict[str, dict] = {}
    for pid in sorted(entries.keys()):
        profile_vec, chunk_vecs = entries[pid]
        samples = _select_representative_samples(chunk_vecs, k_max=64)
        q_samples = quantize(samples)
        encoded = base64.b64encode(q_samples.tobytes()).decode("ascii")
        personas_data[pid] = {
            "profile": [round(float(x), 4) for x in profile_vec.tolist()],
            "samples": encoded,
            "n": int(len(samples)),
        }

    payload = {
        "model": "bge-small-en-v1.5",
        "dim": 384,
        "personas": personas_data,
    }
    (out_dir / "router.json").write_text(
        json.dumps(payload, ensure_ascii=False), encoding="utf-8"
    )
    return payload


def write_index(
    out: Path, router_path: Path, statuses: dict[str, str]
) -> dict:
    """Write index.json summarizing versions, sizes, words, and status per persona."""
    out_dir = Path(out)
    out_dir.mkdir(parents=True, exist_ok=True)
    router_bytes = router_path.read_bytes() if router_path.exists() else b""
    router_ver = hashlib.sha256(router_bytes).hexdigest()[:12]

    personas_index: dict[str, dict] = {}
    for pid in sorted(statuses.keys()):
        lib_dir = out_dir / pid
        meta_path = lib_dir / "meta.json"
        chunks_path = lib_dir / "chunks.json.gz"
        vecs_path = lib_dir / "vectors.bin"
        if not (meta_path.exists() and chunks_path.exists() and vecs_path.exists()):
            continue
        m_bytes = meta_path.read_bytes()
        c_bytes = chunks_path.read_bytes()
        v_bytes = vecs_path.read_bytes()
        meta = json.loads(m_bytes.decode("utf-8"))

        h = hashlib.sha256()
        h.update(m_bytes)
        h.update(c_bytes)
        h.update(v_bytes)
        personas_index[pid] = {
            "version": h.hexdigest()[:12],
            "bytes": len(m_bytes) + len(c_bytes) + len(v_bytes),
            "words": int(meta.get("words", 0)),
            "status": statuses[pid],
        }

    payload = {
        "builtAt": _utc_now_iso(),
        "router": {"version": router_ver},
        "personas": personas_index,
    }
    (out_dir / "index.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return payload
