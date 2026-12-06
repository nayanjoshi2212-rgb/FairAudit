"""Fairness metric computation. This module owns all Fairlearn usage.

It returns numbers only. It does not decide pass/fail and it does not write
recommendations — that is the .NET rule engine's job.
"""
import time
from typing import List, Optional

import numpy as np
import pandas as pd
from fairlearn.metrics import (
    MetricFrame,
    count,
    demographic_parity_difference,
    demographic_parity_ratio,
    equal_opportunity_difference,
    equalized_odds_difference,
    false_positive_rate,
    selection_rate,
    true_positive_rate,
)

from .config import resolve_csv_path
from .schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    AttributeResult,
    DatasetInfo,
    GroupStat,
    MetricResult,
)

LABELS = {
    "demographic_parity_difference": "Demographic parity difference",
    "equal_opportunity_difference": "Equal opportunity difference",
    "disparate_impact_ratio": "Disparate impact ratio",
    "equalized_odds_difference": "Equalized odds difference",
}
NEEDS_TRUTH = {
    "demographic_parity_difference": False,
    "disparate_impact_ratio": False,
    "equal_opportunity_difference": True,
    "equalized_odds_difference": True,
}


class ValidationError(Exception):
    pass


def _to_binary(series: pd.Series, positive_label: str, column: str) -> pd.Series:
    """Map an outcome column to 1 (favourable) / 0 (unfavourable)."""
    values = series.astype(str).str.strip().str.lower()
    positive = str(positive_label).strip().lower()
    distinct = sorted(values.dropna().unique())
    if len(distinct) > 2:
        raise ValidationError(
            f"Column '{column}' has {len(distinct)} distinct values. "
            "An outcome column must be binary, for example 0/1 or approved/rejected."
        )
    if positive not in distinct:
        raise ValidationError(
            f"Positive label '{positive_label}' was not found in column '{column}'. "
            f"Values present: {', '.join(distinct)}."
        )
    return (values == positive).astype(int)


def load_and_validate(req: AnalyzeRequest) -> pd.DataFrame:
    try:
        df = pd.read_csv(resolve_csv_path(req.csv_path))
    except FileNotFoundError:
        raise ValidationError("The uploaded CSV file could not be found.")
    except Exception as exc:
        raise ValidationError(f"The CSV could not be read: {exc}")

    needed = [req.y_pred, *req.sensitive_attributes] + ([req.y_true] if req.y_true else [])
    missing = [c for c in needed if c not in df.columns]
    if missing:
        raise ValidationError(f"Columns not found in the CSV: {', '.join(missing)}")

    for key in req.metrics:
        if key not in LABELS:
            raise ValidationError(f"Unknown metric '{key}'.")
    return df


def analyse(req: AnalyzeRequest) -> AnalyzeResponse:
    started = time.perf_counter()
    df = load_and_validate(req)
    total_rows = len(df)

    cols = [req.y_pred, *req.sensitive_attributes] + ([req.y_true] if req.y_true else [])
    clean = df[cols].dropna()
    used_rows = len(clean)
    if used_rows == 0:
        raise ValidationError("No complete rows left after dropping blanks in the selected columns.")

    y_pred = _to_binary(clean[req.y_pred], req.positive_label, req.y_pred)
    y_true = _to_binary(clean[req.y_true], req.positive_label, req.y_true) if req.y_true else None
    has_truth = y_true is not None

    results: List[AttributeResult] = []
    for attr in req.sensitive_attributes:
        groups = clean[attr].astype(str)
        results.append(_analyse_attribute(attr, groups, y_true, y_pred, req))

    return AnalyzeResponse(
        dataset=DatasetInfo(
            total_rows=total_rows,
            used_rows=used_rows,
            dropped_rows=total_rows - used_rows,
            has_ground_truth=has_truth,
        ),
        attributes=results,
        engine="fairlearn",
        duration_ms=int((time.perf_counter() - started) * 1000),
    )


def _analyse_attribute(attr, groups, y_true, y_pred, req: AnalyzeRequest) -> AttributeResult:
    has_truth = y_true is not None

    # ---- per-group statistics, used by the charts and the group table ----
    funcs = {"count": count, "selection_rate": selection_rate}
    if has_truth:
        funcs["true_positive_rate"] = true_positive_rate
        funcs["false_positive_rate"] = false_positive_rate

    frame = MetricFrame(
        metrics=funcs,
        y_true=y_true if has_truth else y_pred,  # ignored when only selection_rate is used
        y_pred=y_pred,
        sensitive_features=groups,
    )
    by_group = frame.by_group

    stats: List[GroupStat] = []
    for name, row in by_group.iterrows():
        n = int(row["count"])
        stats.append(
            GroupStat(
                group=str(name),
                count=n,
                selection_rate=_f(row["selection_rate"]),
                true_positive_rate=_f(row.get("true_positive_rate")) if has_truth else None,
                false_positive_rate=_f(row.get("false_positive_rate")) if has_truth else None,
                small_sample=n < req.min_group_size,
            )
        )
    stats.sort(key=lambda s: s.selection_rate, reverse=True)

    # ---- the four fairness metrics ----
    metrics: List[MetricResult] = []
    if len(stats) < 2:
        note = "Only one group is present in this attribute, so group differences are undefined."
        for key in req.metrics:
            metrics.append(MetricResult(key=key, label=LABELS[key], value=None,
                                        needs_truth=NEEDS_TRUTH[key], computed=False, note=note))
        return AttributeResult(attribute=attr, groups=stats, metrics=metrics,
                               best_group=stats[0].group if stats else None,
                               worst_group=stats[-1].group if stats else None)
    for key in req.metrics:
        needs_truth = NEEDS_TRUTH[key]
        if needs_truth and not has_truth:
            metrics.append(
                MetricResult(
                    key=key, label=LABELS[key], value=None, needs_truth=True, computed=False,
                    note="Needs a real-outcome column. Only the decision column was supplied.",
                )
            )
            continue
        try:
            value = _compute(key, y_true, y_pred, groups)
            metrics.append(
                MetricResult(key=key, label=LABELS[key], value=_f(value),
                             needs_truth=needs_truth, computed=True)
            )
        except Exception as exc:
            metrics.append(
                MetricResult(key=key, label=LABELS[key], value=None, needs_truth=needs_truth,
                             computed=False, note=f"Could not be computed: {exc}")
            )

    return AttributeResult(
        attribute=attr,
        groups=stats,
        metrics=metrics,
        best_group=stats[0].group if stats else None,
        worst_group=stats[-1].group if stats else None,
    )


def _compute(key: str, y_true, y_pred, groups) -> float:
    if key == "demographic_parity_difference":
        return demographic_parity_difference(y_pred, y_pred, sensitive_features=groups)
    if key == "disparate_impact_ratio":
        return demographic_parity_ratio(y_pred, y_pred, sensitive_features=groups)
    if key == "equal_opportunity_difference":
        return equal_opportunity_difference(y_true, y_pred, sensitive_features=groups)
    if key == "equalized_odds_difference":
        return equalized_odds_difference(y_true, y_pred, sensitive_features=groups)
    raise ValueError(f"Unknown metric {key}")


def _f(value) -> Optional[float]:
    if value is None or not np.isfinite(float(value)):
        return None
    return round(float(value), 4)
