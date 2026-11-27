from pantheon_corpus.chunk import chunk_sections
from pantheon_corpus.clean import Section


def _words(n: int, prefix: str = "word") -> str:
    # Build sentences of ~10 words so sentence/paragraph splitting works naturally
    out = []
    for i in range(n):
        w = f"{prefix}{i}"
        if (i + 1) % 10 == 0:
            w += "."
        out.append(w)
    if not out[-1].endswith("."):
        out[-1] += "."
    return " ".join(out)


def test_chunk_sizes_within_bounds() -> None:
    text = "\n\n".join([_words(120, f"p{i}_") for i in range(8)])  # 960 words
    chunks = chunk_sections([Section(label="Chapter I", text=text)], work_idx=0)
    assert len(chunks) >= 3
    for c in chunks[:-1]:
        wc = len(c.text.split())
        assert 80 <= wc <= 380
    assert len(chunks[-1].text.split()) <= 380


def test_no_cross_section() -> None:
    s1 = Section(label="Chapter I", text=_words(180, "alpha"))
    s2 = Section(label="Chapter II", text=_words(180, "beta"))
    chunks = chunk_sections([s1, s2], work_idx=2)
    c1 = [c for c in chunks if c.section == "Chapter I"]
    c2 = [c for c in chunks if c.section == "Chapter II"]
    assert c1 and c2
    assert all("beta" not in c.text for c in c1)
    assert all("alpha" not in c.text for c in c2)
    assert all(c.work_idx == 2 for c in chunks)


def test_overlap_present() -> None:
    text = "\n\n".join([_words(90, f"s{i}_") for i in range(6)])
    chunks = chunk_sections([Section(label="Essay", text=text)], work_idx=0, target=250, overlap=40)
    assert len(chunks) >= 2
    first_tail = set(chunks[0].text.split()[-45:])
    second_head = set(chunks[1].text.split()[:50])
    assert len(first_tail & second_head) >= 15


def test_short_section_merged() -> None:
    s1 = Section(label="Maxim I", text=_words(30, "short"))
    s2 = Section(label="Maxim II", text=_words(150, "longer"))
    chunks = chunk_sections([s1, s2], work_idx=0, min_words=80)
    assert len(chunks) == 1
    assert "short0" in chunks[0].text
    assert "longer0" in chunks[0].text
