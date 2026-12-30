import csv
import hashlib
import io
from pathlib import Path

MAX_BYTES = 50 * 1024 * 1024
csv.field_size_limit(MAX_BYTES)


def _source(path: str):
    with Path(path).open("rb") as source:
        raw = source.read(MAX_BYTES + 1)
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError("Ukuran CSV tidak valid")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    def read(separator):
        return csv.reader(io.StringIO(text, newline=""), delimiter=separator, strict=True)
    def header(rows):
        return next((row for row in rows if row), [])
    rows = read(",")
    try:
        columns = header(rows)
    except csv.Error:
        # Quoted semicolon headers are invalid under strict comma parsing.
        rows = read(";")
        columns = header(rows)
        if len(columns) < 2:
            raise
    if len(columns) == 1 and ";" in columns[0]:
        alternative = read(";")
        alternate_columns = header(alternative)
        if len(alternate_columns) > 1:
            rows, columns = alternative, alternate_columns
    if not columns:
        raise ValueError("CSV tidak punya kolom")
    return hashlib.sha256(raw).hexdigest(), columns, rows


def inspect_dataset(path: str):
    fingerprint, columns, _ = _source(path)
    return {"fingerprint": fingerprint, "columns": columns}


def project_dataset(path: str, expected: str, selected: list[int]) -> bytes:
    fingerprint, columns, rows = _source(path)
    if fingerprint != expected:
        raise ValueError("CSV berubah. Impor ulang untuk meninjau kolom.")
    if not selected or len(set(selected)) != len(selected):
        raise ValueError("Pilihan kolom tidak valid")
    if any(index < 0 or index >= len(columns) for index in selected):
        raise ValueError("Pilihan kolom tidak valid")
    indices = sorted(selected)
    output = io.StringIO(newline="")
    writer = csv.writer(output, quoting=csv.QUOTE_ALL)
    writer.writerow([columns[index] for index in indices])
    for row in rows:
        if not row:
            continue
        if len(row) > len(columns):
            raise ValueError("Jumlah nilai pada baris melebihi jumlah kolom")
        writer.writerow([row[index] if index < len(row) else "" for index in indices])
    return output.getvalue().encode("utf-8")
