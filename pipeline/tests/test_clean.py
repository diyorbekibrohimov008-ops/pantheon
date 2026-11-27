from pantheon_corpus.clean import clean
from pantheon_corpus.fetch import RawDoc
from pantheon_corpus.manifest import Work


def _work() -> Work:
    return Work(title="Test", type="book", source="gutenberg", ref="1")


def test_strips_gutenberg_boilerplate() -> None:
    raw = """The Project Gutenberg eBook of The Prince
This eBook is for the use of anyone anywhere at no cost.
*** START OF THE PROJECT GUTENBERG EBOOK THE PRINCE ***

CHAPTER I

All states and powers that hold dominion over men are republics or principalities.

*** END OF THE PROJECT GUTENBERG EBOOK THE PRINCE ***
Project Gutenberg Literary Archive Foundation license text here."""
    secs = clean(RawDoc(work=_work(), title="The Prince", text=raw, kind="gutenberg", url=None))
    joined = "\n".join(s.text for s in secs)
    assert "Project Gutenberg" not in joined
    assert "Literary Archive Foundation" not in joined
    assert "republics or principalities" in joined


def test_drops_translator_preface() -> None:
    raw = """*** START OF THE PROJECT GUTENBERG EBOOK TEST ***

INTRODUCTION

This translator introduction explains the historical context at great length and should not be attributed to the author.

CHAPTER I

Actual words of the author begin right here in the first chapter.

*** END OF THE PROJECT GUTENBERG EBOOK TEST ***"""
    secs = clean(RawDoc(work=_work(), title="Test", text=raw, kind="gutenberg", url=None))
    joined = "\n".join(s.text for s in secs)
    assert "translator introduction" not in joined
    assert "Actual words of the author" in joined


def test_ocr_dehyphenates() -> None:
    raw = "A wise prince studies the art of gov-\nernment and mil-\nitary discipline.\n"
    secs = clean(RawDoc(work=_work(), title="OCR", text=raw, kind="ocr", url=None))
    assert "government" in secs[0].text
    assert "military" in secs[0].text


def test_drops_running_headers() -> None:
    lines = []
    for p in range(1, 9):
        lines.append("MEMOIRS OF BISMARCK")
        lines.append(str(p))
        lines.append(f"Paragraph {p} discusses diplomacy and alliances in Europe.")
    raw = "\n".join(lines)
    secs = clean(RawDoc(work=_work(), title="Memoirs", text=raw, kind="ocr", url=None))
    joined = "\n".join(s.text for s in secs)
    assert "MEMOIRS OF BISMARCK" not in joined
    assert "Paragraph 8 discusses diplomacy" in joined


def test_sections_split_on_chapter_and_letter() -> None:
    raw = """LETTER I

On saving time and choosing your company wisely.

LETTER II

On reading a few worthy books deeply rather than skimming many.

CHAPTER III

On steadfast judgment in public affairs."""
    secs = clean(RawDoc(work=_work(), title="Letters", text=raw, kind="plain", url=None))
    assert [s.label for s in secs] == ["LETTER I", "LETTER II", "CHAPTER III"]
    assert "saving time" in secs[0].text
    assert "steadfast judgment" in secs[2].text


def test_body_heading_with_period_and_ordinal() -> None:
    raw = """*** START OF THE PROJECT GUTENBERG EBOOK TEST ***

EDITOR'S NOTE.

Oscar Levy wrote this editorial introduction to the edition.

CHAPTER I. PREJUDICES OF PHILOSOPHERS

The Will to Truth, which is to tempt us to many a hazardous enterprise.

FIRST ESSAY. GOOD AND EVIL

These English psychologists, whom we have to thank for the only attempts hitherto.

*** END OF THE PROJECT GUTENBERG EBOOK TEST ***"""
    secs = clean(RawDoc(work=_work(), title="Test", text=raw, kind="gutenberg", url=None))
    joined = "\n".join(s.text for s in secs)
    assert "Oscar Levy" not in joined
    assert "Will to Truth" in joined
    assert "English psychologists" in joined


def test_front_matter_does_not_swallow_entire_book() -> None:
    filler = " ".join(["Society in every state is a blessing, but government is a necessary evil."] * 250)
    raw = f"""*** START OF THE PROJECT GUTENBERG EBOOK COMMON SENSE ***

INTRODUCTION.

Perhaps the sentiments contained in the following pages are not yet sufficiently fashionable.

OF THE ORIGIN AND DESIGN OF GOVERNMENT IN GENERAL

{filler}

*** END OF THE PROJECT GUTENBERG EBOOK COMMON SENSE ***"""
    secs = clean(RawDoc(work=_work(), title="Common Sense", text=raw, kind="gutenberg", url=None))
    joined = "\n".join(s.text for s in secs)
    assert len(joined.split()) > 2000
    assert "necessary evil" in joined


def test_strips_pg_preamble_before_triple_asterisk() -> None:
    raw = """*** START OF THE PROJECT GUTENBERG EBOOK DECLARATION ***

The United States Declaration of Independence was the first E-text released by Project Gutenberg, early in 1971.

***

Transcribers’ Notes

NOTE: This file contains the original contents of the very first eBook in the Project Gutenberg collection.

***

THE DECLARATION OF INDEPENDENCE

When in the Course of human events, it becomes necessary for one people to dissolve the political bands.

*** END OF THE PROJECT GUTENBERG EBOOK DECLARATION ***"""
    secs = clean(RawDoc(work=_work(), title="Declaration", text=raw, kind="gutenberg", url=None))
    joined = "\n".join(s.text for s in secs)
    assert "Project Gutenberg" not in joined
    assert "Transcribers" not in joined
    assert "Course of human events" in joined


def test_strips_numbered_transcribers_note_paragraph() -> None:
    raw = """*** START OF THE PROJECT GUTENBERG EBOOK BURKE ***

CHAPTER I

A state without the means of some change is without the means of its conservation.

[24] Transcriber's note: Footnote missing in original text.

Society is indeed a contract.

*** END OF THE PROJECT GUTENBERG EBOOK BURKE ***"""
    secs = clean(RawDoc(work=_work(), title="Burke", text=raw, kind="gutenberg", url=None))
    joined = "\n".join(s.text for s in secs)
    assert "Transcriber" not in joined
    assert "means of its conservation" in joined
    assert "Society is indeed a contract" in joined
