import csv
import io

import pytest

from core.dataset_review import inspect_dataset, project_dataset


def test_header_and_projection_preserve_positions_and_only_selected_values(tmp_path):
    source = tmp_path / "input.csv"
    original = b'\xef\xbb\xbf"email";"email";"notes"\r\n"PRIVATE";"retained@example.com";"01\nabc"\r\n'
    source.write_bytes(original)
    review = inspect_dataset(str(source))
    assert review["columns"] == ["email", "email", "notes"]
    assert "PRIVATE" not in str(review)
    filtered = project_dataset(str(source), review["fingerprint"], [2, 1])
    assert list(csv.reader(io.StringIO(filtered.decode("utf-8")))) == [
        ["email", "notes"],
        ["retained@example.com", "01\nabc"],
    ]
    assert b"PRIVATE" not in filtered
    assert source.read_bytes() == original


@pytest.mark.parametrize("indices", [[], [0, 0], [2], [-1]])
def test_projection_rejects_invalid_indices(tmp_path, indices):
    source = tmp_path / "input.csv"
    source.write_text("email,target\nsecret,yes\n", encoding="utf-8")
    with pytest.raises(ValueError, match="Pilihan kolom"):
        project_dataset(str(source), inspect_dataset(str(source))["fingerprint"], indices)


def test_replaced_csv_requires_a_new_review_even_with_the_same_header(tmp_path):
    source = tmp_path / "input.csv"
    source.write_text("email,target\nsecret,yes\n", encoding="utf-8")
    review = inspect_dataset(str(source))
    source.write_text("email,target\nnew-secret,no\n", encoding="utf-8")
    with pytest.raises(ValueError, match="CSV berubah"):
        project_dataset(str(source), review["fingerprint"], [1])
