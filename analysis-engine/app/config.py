"""Runtime configuration, read from environment variables.

FAIRNESS_STORAGE_ROOT   Directory the engine may read CSVs from. Default: the engine folder.
FAIRNESS_SERVICE_SECRET Shared secret the .NET API sends in X-Service-Secret. If unset the
                        check is skipped (local development only; a warning is logged).
"""
import logging
import os
from pathlib import Path

log = logging.getLogger("fairness")

ENGINE_DIR = Path(__file__).resolve().parent.parent


def storage_root() -> Path:
    return Path(os.environ.get("FAIRNESS_STORAGE_ROOT") or ENGINE_DIR).resolve()


def service_secret() -> str:
    return os.environ.get("FAIRNESS_SERVICE_SECRET", "")


class PathNotAllowed(Exception):
    pass


def resolve_csv_path(raw: str) -> Path:
    """Resolve a caller-supplied path and refuse anything outside the storage root."""
    root = storage_root()
    candidate = Path(raw)
    candidate = (candidate if candidate.is_absolute() else root / candidate).resolve()
    if candidate != root and root not in candidate.parents:
        raise PathNotAllowed("The file is outside the permitted storage area.")
    if candidate.suffix.lower() != ".csv":
        raise PathNotAllowed("Only .csv files can be analysed.")
    return candidate
