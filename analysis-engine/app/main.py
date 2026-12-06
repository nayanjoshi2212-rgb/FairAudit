"""FastAPI service. The .NET Web API is the only expected caller.

Run bound to localhost only:  uvicorn app.main:app --host 127.0.0.1 --port 8000
No CORS is configured on purpose: browsers must never call this service.
"""
import hmac
import logging

from fastapi import Depends, FastAPI, Header, HTTPException

from .config import PathNotAllowed, service_secret
from .metrics import ValidationError, analyse
from .schemas import METRIC_KEYS, AnalyzeRequest, AnalyzeResponse

log = logging.getLogger("fairness")
ENGINE_VERSION = "fairlearn-0.12/engine-0.2.0"

app = FastAPI(
    title="Fairness Analysis Engine",
    version="0.2.0",
    description="Computes fairness metrics with Fairlearn. Numbers only, no database, no rules.",
)


def require_secret(x_service_secret: str = Header(default="")):
    expected = service_secret()
    if expected and not hmac.compare_digest(x_service_secret, expected):
        raise HTTPException(status_code=401, detail="Invalid service credentials.")


@app.get("/health")
def health():
    return {"status": "ok", "metrics": METRIC_KEYS, "engine": ENGINE_VERSION}


@app.post("/analyze", response_model=AnalyzeResponse, dependencies=[Depends(require_secret)])
def analyze(req: AnalyzeRequest):
    try:
        return analyse(req)
    except PathNotAllowed as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception:
        # Do not leak internals (paths, stack) to the caller.
        log.exception("analysis failed")
        raise HTTPException(status_code=500, detail="Analysis failed unexpectedly.")
