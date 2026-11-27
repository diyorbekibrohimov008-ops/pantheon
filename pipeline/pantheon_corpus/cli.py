from __future__ import annotations

import argparse
import sys
import json
from pathlib import Path

import numpy as np

from pantheon_corpus.chunk import Chunk, chunk_sections, effective_wc
from pantheon_corpus.clean import clean
from pantheon_corpus.embed import BgeEmbedder, Embedder
from pantheon_corpus.fetch import fetch_work
from pantheon_corpus.fetch.http import Http
from pantheon_corpus.manifest import Manifest, Work, load_all, load_manifest
from pantheon_corpus.translate import OllamaTranslator
from pantheon_corpus.validate import Report, validate_library_dir
from pantheon_corpus.write import write_index, write_library, write_router

MAX_WORDS_PER_PERSONA = 3_000_000
DEFAULT_TRANSLATED_WORK_WORDS = 35_000


def _repo_root() -> Path:
    here = Path(__file__).resolve()
    # pipeline/pantheon_corpus/cli.py -> repo root is 3 levels up
    return here.parents[2]


def _default_dirs() -> tuple[Path, Path, Path, Path, Path]:
    root = _repo_root()
    return (
        root / "corpus" / "manifests",
        root / "corpus" / "cache",
        root / "corpus" / "private",
        root / "library",
        root / "web" / "personas",
    )


def build_persona(
    manifest: Manifest,
    http: Http,
    embedder: Embedder,
    out_dir: Path,
    private_root: Path,
    max_words_cap: int = MAX_WORDS_PER_PERSONA,
    translator: OllamaTranslator | None = None,
) -> dict:
    """Fetch, clean, chunk, optionally translate, embed, and write one persona library."""
    all_chunks: list[Chunk] = []
    kept_works: list[Work] = []
    total_words = 0

    for work in manifest.works:
        if total_words >= max_words_cap:
            break
        try:
            docs = fetch_work(work, manifest, http, private_root=private_root)
        except Exception as exc:
            print(f"  [warn] {manifest.id} / {work.title}: fetch failed ({exc})", file=sys.stderr, flush=True)
            continue

        is_foreign = bool(work.lang and work.lang.lower() != "en")
        work_idx = len(kept_works)
        work_chunks: list[Chunk] = []
        for doc in docs:
            sections = clean(doc)
            if is_foreign:
                work_chunks.extend(
                    chunk_sections(
                        sections,
                        work_idx=work_idx,
                        target=220,
                        min_words=50,
                        max_words=280,
                        overlap=0,
                    )
                )
            else:
                work_chunks.extend(chunk_sections(sections, work_idx=work_idx))

        if not work_chunks:
            continue

        # Respect per-work or persona word cap BEFORE translation so we never waste GPU time
        work_budget = max_words_cap - total_words
        if work.max_words:
            work_budget = min(work_budget, work.max_words)
        elif is_foreign:
            work_budget = min(work_budget, DEFAULT_TRANSLATED_WORK_WORDS)

        trimmed: list[Chunk] = []
        work_words = 0
        for ch in work_chunks:
            wc = effective_wc(ch.text)
            if work_words + wc > work_budget and trimmed:
                break
            trimmed.append(ch)
            work_words += wc

        if is_foreign and trimmed:
            if translator is None:
                raise RuntimeError(
                    f"Work '{work.title}' has lang='{work.lang}' but no translator was configured"
                )
            trimmed = translator.translate_chunks(trimmed, lang=work.lang.lower(), work_title=work.title)
            work_words = sum(len(c.text.split()) for c in trimmed)

        if trimmed:
            kept_works.append(work)
            all_chunks.extend(trimmed)
            total_words += work_words

    if all_chunks:
        vecs = embedder.encode([c.text for c in all_chunks])
    else:
        vecs = np.zeros((0, 384), dtype=np.float32)

    return write_library(out_dir, manifest, kept_works, all_chunks, vecs)


def build_router_and_index(
    out_dir: Path, personas_dir: Path, embedder: Embedder
) -> dict:
    """Build router.json and index.json from all persona libraries in out_dir."""
    entries: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    statuses: dict[str, str] = {}

    profile_texts: dict[str, str] = {}
    lib_dirs = sorted(
        d for d in out_dir.iterdir() if d.is_dir() and (d / "meta.json").is_file()
    )

    for lib_dir in lib_dirs:
        pid = lib_dir.name
        rep = validate_library_dir(lib_dir)
        if rep.status == "fail":
            print(f"  [skip router] {pid}: status=fail ({rep.warnings})", file=sys.stderr)
            continue
        statuses[pid] = rep.status

        p_file = personas_dir / f"{pid}.json"
        if p_file.is_file():
            pdata = json.loads(p_file.read_text(encoding="utf-8"))
            essence = pdata.get("essence", "")
            beliefs = " ".join(pdata.get("beliefs", []))
            fields = " ".join(pdata.get("fields", []))
            profile_texts[pid] = f"{pdata.get('name', pid)}. {essence} {beliefs} ({fields})".strip()
        else:
            profile_texts[pid] = pid

    pids = sorted(profile_texts.keys())
    if pids:
        profile_vecs = embedder.encode([profile_texts[pid] for pid in pids])
        for i, pid in enumerate(pids):
            raw_vecs = np.frombuffer(
                (out_dir / pid / "vectors.bin").read_bytes(), dtype=np.int8
            ).reshape(-1, 384)
            float_vecs = raw_vecs.astype(np.float32) / 127.0
            entries[pid] = (profile_vecs[i], float_vecs)

    router = write_router(out_dir, entries)
    write_index(out_dir, out_dir / "router.json", statuses)
    return router


def write_report(out_dir: Path) -> list[Report]:
    reports: list[Report] = []
    if not out_dir.exists():
        return reports
    for lib_dir in sorted(
        d for d in out_dir.iterdir() if d.is_dir() and (d / "meta.json").is_file()
    ):
        reports.append(validate_library_dir(lib_dir))

    lines = [
        "# Pantheon Corpus Build Report",
        "",
        "| Persona | Works | Words | Chunks | Status | Warnings |",
        "|---|---:|---:|---:|---|---|",
    ]
    for r in reports:
        warn_str = "; ".join(r.warnings) if r.warnings else "—"
        lines.append(
            f"| {r.id} | {r.works} | {r.words:,} | {r.chunks:,} | {r.status} | {warn_str} |"
        )
    (out_dir / "REPORT.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return reports


def main(argv: list[str] | None = None) -> int:
    manifests_dir, cache_dir, private_root, out_dir, personas_dir = _default_dirs()

    parser = argparse.ArgumentParser(prog="pantheon_corpus")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_build = sub.add_parser("build", help="Fetch, clean, chunk, and embed persona libraries")
    p_build.add_argument("ids", nargs="*", help="Persona IDs to build")
    p_build.add_argument("--all", action="store_true", help="Build all manifests")
    p_build.add_argument("--skip-fetch", action="store_true", help="Use cached responses only")
    p_build.add_argument("--skip-existing", action="store_true", help="Skip personas already built with status ok/small")
    p_build.add_argument("--max-words", type=int, default=MAX_WORDS_PER_PERSONA, help="Per-persona word cap")
    p_build.add_argument("--out", type=Path, default=out_dir)
    p_build.add_argument("--manifests", type=Path, default=manifests_dir)

    p_router = sub.add_parser("router", help="Build router.json and index.json")
    p_router.add_argument("--out", type=Path, default=out_dir)
    p_router.add_argument("--personas", type=Path, default=personas_dir)

    p_rep = sub.add_parser("report", help="Generate REPORT.md validation summary")
    p_rep.add_argument("--out", type=Path, default=out_dir)

    args = parser.parse_args(argv)

    if args.cmd == "build":
        if args.all:
            manifests = load_all(args.manifests)
        else:
            if not args.ids:
                parser.error("Provide persona IDs or --all")
            manifests = [load_manifest(args.manifests / f"{pid}.yaml") for pid in args.ids]

        class _CacheOnlyHttp(Http):
            def _fetch_bytes(self, url: str) -> bytes:
                raise RuntimeError(f"Offline --skip-fetch cache miss for {url}")

        http = _CacheOnlyHttp(cache_dir) if args.skip_fetch else Http(cache_dir)
        embedder = BgeEmbedder()
        translator = OllamaTranslator(cache_dir=cache_dir / "translations")
        try:
            for m in manifests:
                lib_dir = args.out / m.id
                if args.skip_existing and (lib_dir / "meta.json").is_file():
                    rep = validate_library_dir(lib_dir)
                    if rep.status in ("ok", "small"):
                        print(f"[skip] {m.id} ({rep.words} words, {rep.status})", flush=True)
                        continue
                print(f"[build] {m.id} ({len(m.works)} works)...", flush=True)
                meta = build_persona(
                    m,
                    http,
                    embedder,
                    args.out,
                    private_root,
                    max_words_cap=args.max_words,
                    translator=translator,
                )
                print(f"  -> {meta['count']} chunks, {meta['words']} words", flush=True)
        finally:
            translator.unload_all()
        return 0

    if args.cmd == "router":
        embedder = BgeEmbedder()
        router = build_router_and_index(args.out, args.personas, embedder)
        print(f"[router] wrote {len(router['personas'])} personas to {args.out / 'router.json'}")
        return 0

    if args.cmd == "report":
        reports = write_report(args.out)
        print(f"[report] wrote {len(reports)} entries to {args.out / 'REPORT.md'}")
        return 0

    return 1
