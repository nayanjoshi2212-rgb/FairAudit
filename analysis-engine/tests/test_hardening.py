import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.metrics import ValidationError, analyse
from app.schemas import AnalyzeRequest

client = TestClient(app)
BODY = {"csv_path": "data/sample_lending.csv", "y_true": "actual_repaid",
        "y_pred": "model_decision", "positive_label": "1", "sensitive_attributes": ["gender"]}


def test_path_outside_storage_root_rejected():
    r = client.post("/analyze", json={**BODY, "csv_path": "C:/Windows/win.ini"})
    assert r.status_code == 400
    assert "outside" in r.json()["detail"] or "csv" in r.json()["detail"].lower()


def test_parent_traversal_rejected():
    r = client.post("/analyze", json={**BODY, "csv_path": "../README.md"})
    assert r.status_code == 400


def test_non_csv_rejected(tmp_path, monkeypatch):
    (tmp_path / "x.txt").write_text("a,b\n1,2\n")
    monkeypatch.setenv("FAIRNESS_STORAGE_ROOT", str(tmp_path))
    r = client.post("/analyze", json={**BODY, "csv_path": "x.txt"})
    assert r.status_code == 400


def test_secret_enforced_when_configured(monkeypatch):
    monkeypatch.setenv("FAIRNESS_SERVICE_SECRET", "s3cret")
    assert client.post("/analyze", json=BODY).status_code == 401
    assert client.post("/analyze", json=BODY, headers={"X-Service-Secret": "bad"}).status_code == 401
    ok = client.post("/analyze", json=BODY, headers={"X-Service-Secret": "s3cret"})
    assert ok.status_code == 200
    assert client.get("/health").status_code == 200  # health stays open


def test_no_cors_headers():
    r = client.get("/health", headers={"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def _write(tmp_path, monkeypatch, df):
    monkeypatch.setenv("FAIRNESS_STORAGE_ROOT", str(tmp_path))
    df.to_csv(tmp_path / "d.csv", index=False)


def test_single_group_is_undefined_not_zero(tmp_path, monkeypatch):
    _write(tmp_path, monkeypatch, pd.DataFrame({"g": ["A"] * 40, "y": [1, 0] * 20, "p": [1, 0] * 20}))
    r = analyse(AnalyzeRequest(csv_path="d.csv", y_true="y", y_pred="p", sensitive_attributes=["g"]))
    assert all(not m.computed and m.value is None for m in r.attributes[0].metrics)


def test_small_group_flagged(tmp_path, monkeypatch):
    df = pd.DataFrame({"g": ["A"] * 100 + ["B"] * 5, "y": [1, 0] * 52 + [1], "p": [1, 0] * 52 + [0]})
    _write(tmp_path, monkeypatch, df)
    r = analyse(AnalyzeRequest(csv_path="d.csv", y_true="y", y_pred="p", sensitive_attributes=["g"]))
    small = {g.group: g.small_sample for g in r.attributes[0].groups}
    assert small == {"A": False, "B": True}


def test_non_binary_outcome_rejected(tmp_path, monkeypatch):
    df = pd.DataFrame({"g": ["A", "B", "A"], "p": ["x", "y", "z"]})
    _write(tmp_path, monkeypatch, df)
    with pytest.raises(ValidationError, match="binary"):
        analyse(AnalyzeRequest(csv_path="d.csv", y_pred="p", positive_label="x", sensitive_attributes=["g"]))


def test_group_with_no_positives_gives_defined_or_flagged_ratio(tmp_path, monkeypatch):
    df = pd.DataFrame({"g": ["A"] * 50 + ["B"] * 50, "p": [0] * 100})
    df.loc[0, "p"] = 1
    df.loc[1, "p"] = 0
    _write(tmp_path, monkeypatch, df)
    r = analyse(AnalyzeRequest(csv_path="d.csv", y_pred="p", sensitive_attributes=["g"]))
    for m in r.attributes[0].metrics:
        if m.computed:
            assert m.value is None or abs(m.value) < 1e9
