"""Categorical-safe helpers shared by the trainer modules."""

import pandas as pd


def fill_nulls_with_empty(series: pd.Series) -> pd.Series:
    """Return ``series`` with nulls replaced by ``""``.

    ``Series.fillna("")`` raises ``TypeError`` on a categorical column whose
    categories do not already include ``""``. Adding the category first keeps
    the dtype and lets text columns with missing cells reach the vectorizer.
    """
    if isinstance(series.dtype, pd.CategoricalDtype) and "" not in series.cat.categories:
        series = series.cat.add_categories([""])
    return series.fillna("")
