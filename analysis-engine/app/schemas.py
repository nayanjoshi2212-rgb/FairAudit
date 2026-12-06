"""Request and response shapes for the fairness analysis service.

This file IS the contract between the Python engine, the .NET API and Flutter.
Do not change a field name without telling the whole team.
"""
from typing import List, Optional
from pydantic import BaseModel, Field

METRIC_KEYS = [
    "demographic_parity_difference",
    "equal_opportunity_difference",
    "disparate_impact_ratio",
    "equalized_odds_difference",
]


class AnalyzeRequest(BaseModel):
    csv_path: str = Field(..., description="Absolute path of the uploaded CSV on the server")
    y_true: Optional[str] = Field(None, description="Column holding the real outcome. Optional.")
    y_pred: str = Field(..., description="Column holding the model decision")
    positive_label: str = Field("1", description="Value that counts as a favourable outcome")
    sensitive_attributes: List[str] = Field(..., min_length=1)
    metrics: List[str] = Field(default_factory=lambda: list(METRIC_KEYS))
    min_group_size: int = Field(30, ge=1, description="Groups smaller than this are reported but flagged")


class GroupStat(BaseModel):
    group: str
    count: int
    selection_rate: float
    true_positive_rate: Optional[float] = None
    false_positive_rate: Optional[float] = None
    small_sample: bool = False


class MetricResult(BaseModel):
    key: str
    label: str
    value: Optional[float]
    needs_truth: bool
    computed: bool
    note: Optional[str] = None


class AttributeResult(BaseModel):
    attribute: str
    groups: List[GroupStat]
    metrics: List[MetricResult]
    best_group: Optional[str] = None
    worst_group: Optional[str] = None


class DatasetInfo(BaseModel):
    total_rows: int
    used_rows: int
    dropped_rows: int
    has_ground_truth: bool


class AnalyzeResponse(BaseModel):
    status: str = "completed"
    dataset: DatasetInfo
    attributes: List[AttributeResult]
    engine: str
    duration_ms: int
