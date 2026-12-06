import pandas as pd, pytest
from app.metrics import ValidationError, analyse
from app.schemas import AnalyzeRequest

BASE = dict(csv_path="data/sample_lending.csv", y_true="actual_repaid",
            y_pred="model_decision", positive_label="1",
            sensitive_attributes=["gender", "age_band"])

def test_all_four_metrics_computed():
    r = analyse(AnalyzeRequest(**BASE))
    g = next(a for a in r.attributes if a.attribute == "gender")
    assert all(m.computed for m in g.metrics)
    assert len(g.metrics) == 4
    assert r.dataset.used_rows == 1200

def test_known_bias_direction():
    r = analyse(AnalyzeRequest(**BASE))
    g = next(a for a in r.attributes if a.attribute == "gender")
    dp = next(m for m in g.metrics if m.key == "demographic_parity_difference")
    di = next(m for m in g.metrics if m.key == "disparate_impact_ratio")
    assert dp.value > 0.10          # seeded data is biased against Female
    assert di.value < 0.80          # fails the four-fifths rule
    assert g.worst_group == "Female"

def test_matches_manual_calculation():
    df = pd.read_csv("data/sample_lending.csv")
    rates = df.groupby("gender")["model_decision"].mean()
    r = analyse(AnalyzeRequest(**BASE))
    g = next(a for a in r.attributes if a.attribute == "gender")
    dp = next(m for m in g.metrics if m.key == "demographic_parity_difference")
    assert abs(dp.value - (rates.max() - rates.min())) < 1e-3

def test_without_ground_truth():
    req = {**BASE, "y_true": None}
    r = analyse(AnalyzeRequest(**req))
    g = r.attributes[0]
    assert not r.dataset.has_ground_truth
    skipped = [m for m in g.metrics if not m.computed]
    assert {m.key for m in skipped} == {"equal_opportunity_difference", "equalized_odds_difference"}

def test_missing_column_message():
    with pytest.raises(ValidationError, match="not found"):
        analyse(AnalyzeRequest(**{**BASE, "y_pred": "nope"}))

def test_bad_positive_label():
    with pytest.raises(ValidationError, match="Positive label"):
        analyse(AnalyzeRequest(**{**BASE, "positive_label": "approved"}))
