from __future__ import annotations

import io
import json
import tarfile
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pantheon_corpus.fetch import RawDoc
    from pantheon_corpus.fetch.http import Http
    from pantheon_corpus.manifest import Work

MILLER_CENTER_TGZ = "https://data.millercenter.org/miller_center_speeches.tgz"


def fetch_millercenter(work: Work, http: Http) -> list[RawDoc]:
    from pantheon_corpus.fetch import RawDoc

    url = work.ref.strip() if work.ref.startswith("http") else MILLER_CENTER_TGZ
    data = http.get(url)
    target_pres = (work.president or "").strip().lower()
    docs: list[RawDoc] = []

    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tf:
        for member in tf.getmembers():
            if not member.isfile() or not member.name.endswith(".json"):
                continue
            fobj = tf.extractfile(member)
            if fobj is None:
                continue
            payload = json.loads(fobj.read().decode("utf-8", errors="replace"))
            pres = str(payload.get("president") or "").lower()
            if target_pres and target_pres not in pres:
                continue
            transcript = str(payload.get("transcript") or payload.get("text") or "").strip()
            if not transcript:
                continue
            title = str(payload.get("title") or member.name)
            date = str(payload.get("date") or "")
            header = f"SECTION {title}" + (f" ({date})" if date else "")
            docs.append(
                RawDoc(
                    work=work,
                    title=title,
                    text=f"{header}\n\n{transcript}",
                    kind="plain",
                    url=payload.get("url") or url,
                )
            )
    return docs
