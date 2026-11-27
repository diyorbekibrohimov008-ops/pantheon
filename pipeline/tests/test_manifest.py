from pathlib import Path
import pytest
from pydantic import ValidationError

from pantheon_corpus.manifest import load_manifest, load_all


def test_loads_valid_yaml(tmp_path: Path) -> None:
    p = tmp_path / "machiavelli.yaml"
    p.write_text(
        """id: machiavelli
name: Niccolò Machiavelli
author_dates: [1469, 1527]
aliases_in_catalog:
  - "Machiavelli, Niccolò"
works:
  - title: The Prince
    type: book
    source: gutenberg
    ref: "1232"
    translator: W. K. Marriott
    year: 1908
  - title: Discourses on Livy
    type: book
    source: gutenberg
    ref: "10827"
    translator: Ninian Hill Thomson
    year: 1883
""",
        encoding="utf-8",
    )
    m = load_manifest(p)
    assert m.id == "machiavelli"
    assert m.author_dates == (1469, 1527)
    assert len(m.works) == 2
    assert m.works[0].ref == "1232"
    assert m.aliases_in_catalog == ["Machiavelli, Niccolò"]


def test_rejects_unknown_source(tmp_path: Path) -> None:
    p = tmp_path / "seneca.yaml"
    p.write_text(
        """id: seneca
name: Seneca
author_dates: [-4, 65]
works:
  - title: Moral Letters
    type: letters
    source: unknown_source
    ref: "123"
""",
        encoding="utf-8",
    )
    with pytest.raises(ValidationError):
        load_manifest(p)


def test_id_must_match_filename(tmp_path: Path) -> None:
    p = tmp_path / "machiavelli.yaml"
    p.write_text(
        """id: seneca
name: Seneca
author_dates: [-4, 65]
works: []
""",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="machiavelli"):
        load_manifest(p)


def test_load_all_sorted_by_id(tmp_path: Path) -> None:
    (tmp_path / "seneca.yaml").write_text(
        "id: seneca\nname: Seneca\nauthor_dates: [-4, 65]\nworks: []\n",
        encoding="utf-8",
    )
    (tmp_path / "bacon.yaml").write_text(
        "id: bacon\nname: Francis Bacon\nauthor_dates: [1561, 1626]\nworks: []\n",
        encoding="utf-8",
    )
    all_m = load_all(tmp_path)
    assert [m.id for m in all_m] == ["bacon", "seneca"]
