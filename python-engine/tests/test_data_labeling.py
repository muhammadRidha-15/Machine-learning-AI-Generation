"""
Tests for `data_labeling` execution contracts (TICK-956).

Each case runs real sandboxed code through ExecutionEngine (Jupyter kernel),
mirroring `test_engine.py`: the label step must produce >=2 non-empty classes,
keep the source column, and render one inline bar plot.
"""

import os
import sys

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.engine import ExecutionEngine
from core.session_manager import SessionManager


@pytest.fixture
def engine():
    manager = SessionManager(idle_timeout_minutes=5)
    yield ExecutionEngine(manager=manager)
    manager.shutdown()


def _write_csv(tmp_path, name, frame):
    path = tmp_path / name
    frame.to_csv(path, index=False, encoding="utf-8")
    return str(path)


def _labels(engine, session_id, column):
    preview = engine.get_session_preview(session_id, limit=50)
    return [row[column] for row in preview["data"]]


def test_binary_threshold_labeling_drops_numeric_source_and_plots(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "ratings.csv",
        pd.DataFrame({"review": ["a", "b", "c", "d"], "rating": [5, 2, 4, 1]}),
    )
    session_id, _ = engine.create_session(csv_path)

    result = engine.execute_session_step(
        session_id,
        "\n".join(
            [
                "import matplotlib.pyplot as plt",
                "target = 'sentiment'",
                "df[target] = df['rating'].apply(lambda v: 'positif' if v >= 4 else 'negatif')",
                "df = df.drop(columns=['rating'])",
                "if df[target].isna().any(): raise ValueError('Label kosong')",
                "if df[target].nunique() < 2: raise ValueError('Label hanya 1 kelas')",
                "df[target] = df[target].astype(str).str.strip().str.lower()",
                "print(df[target].value_counts().to_dict())",
                "df[target].value_counts().plot(kind='bar')",
                "plt.tight_layout(); plt.show(); plt.close()",
            ]
        ),
    )

    assert result["success"] is True, result["stderr"]
    assert result["plots"], "grafik batang wajib dihasilkan"
    assert "sentiment" in result["new_profile"]["columns"]
    assert "rating" not in result["new_profile"]["columns"]
    assert "review" in result["new_profile"]["columns"]
    labels = _labels(engine, session_id, "sentiment")
    assert set(labels) == {"positif", "negatif"}
    assert all(label.strip() for label in labels)


def test_keyword_rules_labeling_produces_multiple_classes(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "reviews.csv",
        pd.DataFrame(
            {
                "review": [
                    "produk bagus sekali",
                    "pengiriman lambat",
                    "barang rusak",
                    "pelayanan mantap",
                ]
            }
        ),
    )
    session_id, _ = engine.create_session(csv_path)

    result = engine.execute_session_step(
        session_id,
        "\n".join(
            [
                "import matplotlib.pyplot as plt",
                "POSITIVE = {'bagus', 'mantap', 'puas', 'suka'}",
                "NEGATIVE = {'jelek', 'lambat', 'rusak', 'parah'}",
                "def keyword_label(text):",
                "    words = set(str(text or '').lower().split())",
                "    if words & POSITIVE: return 'positif'",
                "    if words & NEGATIVE: return 'negatif'",
                "    return 'netral'",
                "df['sentiment'] = df['review'].map(keyword_label)",
                "if df['sentiment'].nunique() < 2: raise ValueError('Label hanya 1 kelas')",
                "print(df['sentiment'].value_counts().to_dict())",
                "df['sentiment'].value_counts().plot(kind='bar')",
                "plt.show()",
            ]
        ),
    )

    assert result["success"] is True, result["stderr"]
    assert result["plots"]
    assert "review" in result["new_profile"]["columns"]
    labels = _labels(engine, session_id, "sentiment")
    assert set(labels) == {"positif", "negatif"}
    assert len(labels) == 4


def test_lexicon_sentiment_handles_indonesian_negation_and_english_vader(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "mixed_reviews.csv",
        pd.DataFrame(
            {
                "review": [
                    "produk ini bagus",
                    "tidak bagus",
                    "this product is great",
                    "this is terrible",
                ]
            }
        ),
    )
    session_id, _ = engine.create_session(csv_path)

    result = engine.execute_session_step(
        session_id,
        "\n".join(
            [
                "import matplotlib.pyplot as plt",
                "from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer",
                "analyzer = SentimentIntensityAnalyzer()",
                "POSITIVE = {'bagus', 'baik', 'senang', 'puas', 'suka', 'mantap'}",
                "NEGATIVE = {'jelek', 'buruk', 'kecewa', 'parah', 'lambat', 'mahal', 'rusak'}",
                "NEGATIONS = {'tidak', 'bukan', 'kurang', 'jangan', 'belum'}",
                "def lexicon_score(text):",
                "    words = str(text or '').lower().split()",
                "    score = 0",
                "    for index, word in enumerate(words):",
                "        value = 1 if word in POSITIVE else -1 if word in NEGATIVE else 0",
                "        if value and index > 0 and words[index - 1] in NEGATIONS:",
                "            value = -value",
                "        score += value",
                "    return score",
                "def sentiment_label(text):",
                "    score = lexicon_score(text)",
                "    if score > 0: return 'positif'",
                "    if score < 0: return 'negatif'",
                "    compound = analyzer.polarity_scores(str(text or ''))['compound']",
                "    if compound >= 0.05: return 'positif'",
                "    if compound <= -0.05: return 'negatif'",
                "    return 'netral'",
                "df['sentiment'] = df['review'].map(sentiment_label)",
                "if df['sentiment'].nunique() < 2: raise ValueError('Label hanya 1 kelas')",
                "print(df[['review', 'sentiment']].to_dict(orient='records'))",
                "df['sentiment'].value_counts().plot(kind='bar')",
                "plt.show()",
            ]
        ),
    )

    assert result["success"] is True, result["stderr"]
    assert result["plots"]
    preview = engine.get_session_preview(session_id, limit=10)
    mapping = {row["review"]: row["sentiment"] for row in preview["data"]}
    assert mapping["produk ini bagus"] == "positif"
    assert mapping["tidak bagus"] == "negatif"
    assert mapping["this product is great"] == "positif"
    assert mapping["this is terrible"] == "negatif"
