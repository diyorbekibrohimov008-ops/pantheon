from __future__ import annotations

import zipfile
from pathlib import Path
from typing import TYPE_CHECKING

from bs4 import BeautifulSoup
from pypdf import PdfReader

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.manifest import Manifest, Work


def _read_epub(path: Path) -> str:
    parts: list[str] = []
    with zipfile.ZipFile(path, "r") as zf:
        names = sorted(
            n
            for n in zf.namelist()
            if n.lower().endswith((".xhtml", ".html", ".htm"))
        )
        for name in names:
            soup = BeautifulSoup(zf.read(name).decode("utf-8", errors="replace"), "html.parser")
            for tag in soup(["script", "style"]):
                tag.decompose()
            txt = "\n\n".join(
                line.strip() for line in soup.get_text("\n").splitlines() if line.strip()
            )
            if txt:
                parts.append(txt)
    return "\n\n".join(parts)


def _read_pdf(path: Path) -> str:
    reader = PdfReader(str(path))
    pages = [(p.extract_text() or "").strip() for p in reader.pages]
    return "\n\n".join(p for p in pages if p)


def fetch_private(
    work: Work, manifest: Manifest, private_root: Path | None = None
) -> list[RawDoc]:
    from pantheon_corpus.fetch import RawDoc

    root = private_root if private_root is not None else Path("corpus/private")
    folder = root / (work.ref.strip() or manifest.id)
    if not folder.exists() or not folder.is_dir():
        return []

    docs: list[RawDoc] = []
    for path in sorted(folder.iterdir()):
        if not path.is_file():
            continue
        ext = path.suffix.lower()
        if ext in (".txt", ".md"):
            text = path.read_text(encoding="utf-8", errors="replace")
        elif ext == ".pdf":
            text = _read_pdf(path)
        elif ext == ".epub":
            text = _read_epub(path)
        else:
            continue
        if text.strip():
            docs.append(
                RawDoc(
                    work=work,
                    title=f"{work.title} ({path.stem})",
                    text=text,
                    kind="plain",
                    url=None,
                )
            )
    return docs
