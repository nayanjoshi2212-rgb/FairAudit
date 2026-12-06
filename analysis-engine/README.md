# Fairness Analysis Engine (Step 1)

Python + Fairlearn service. Computes the four fairness metrics and per-group
statistics, and returns JSON. It has **no database and no rules** — the .NET API
stores the numbers and decides pass/fail.

## Setup (Windows)

```cmd
cd C:\projects\fairness-audit\analysis-engine
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## Run

```cmd
.venv\Scripts\activate
uvicorn app.main:app --reload --port 8000
```

Open http://localhost:8000/docs, expand **POST /analyze**, click *Try it out* and
paste:

```json
{
  "csv_path": "data/sample_lending.csv",
  "y_true": "actual_repaid",
  "y_pred": "model_decision",
  "positive_label": "1",
  "sensitive_attributes": ["gender", "age_band"]
}
```

## Tests

```cmd
python -m pytest tests -q
```

Six tests, including one that checks Fairlearn's demographic parity difference
against a manual pandas calculation.

## Metric mapping (Fairlearn function names)

| Our key | Fairlearn function | Needs real outcome |
|---|---|---|
| `demographic_parity_difference` | `demographic_parity_difference` | No |
| `disparate_impact_ratio` | `demographic_parity_ratio` | No |
| `equal_opportunity_difference` | `equal_opportunity_difference` | Yes |
| `equalized_odds_difference` | `equalized_odds_difference` | Yes |

If `y_true` is not supplied, the last two are returned with `"computed": false`
and a note, instead of failing the whole request.

## Sample dataset

`data/sample_lending.csv` — 1,200 rows, deliberately biased against Female
applicants and the 60+ age band, so every metric visibly fails. Regenerate with
`python data/make_sample.py`.

## Contract

`app/schemas.py` is the agreed request/response shape. Nayan maps the response to
SQL tables, Ans builds Flutter screens against it. Do not rename a field without
telling both.
