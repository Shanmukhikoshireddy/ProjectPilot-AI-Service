from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODEL_ID = "sentence-transformers/all-MiniLM-L6-v2"
REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
DIMENSIONS = 384
ENCODER_ID = f"{MODEL_ID}@{REVISION}:masked-mean-v1"


class ServiceUnavailable(RuntimeError):
    pass


import os, json
from contextvars import ContextVar
from datetime import date
from dotenv import load_dotenv

load_dotenv(ROOT / ".env")
MODE = os.getenv("DATA_MODE", "demo").strip().lower()
assert MODE in ("demo", "azure")
PROJECT = tuple(os.getenv("ADO_" + k, "").strip() for k in ("ORGANIZATION", "PROJECT", "TEAM"))
ADO_API_VERSION = os.getenv("ADO_API_VERSION", "7.1").strip()
ADO_WRITEBACK_ENABLED = os.getenv("ADO_WRITEBACK_ENABLED", "false").strip().casefold() == "true"
SCOPE = "demo" if MODE == "demo" else json.dumps(PROJECT)

def _project_options():
    raw = os.getenv("ADO_PROJECT_OPTIONS", "").strip()
    options = []
    for entry in raw.split(",") if raw else []:
        parts = [part.strip() for part in entry.split("|", 2)]
        if len(parts) == 3 and all(parts):
            options.append({"id": parts[1], "name": parts[1], "organization": parts[0], "team": parts[2]})
    if not options and all(PROJECT):
        options.append({"id": PROJECT[1], "name": PROJECT[1], "organization": PROJECT[0], "team": PROJECT[2]})
    return options

PROJECT_OPTIONS = _project_options()
ACTIVE_PROJECT = ContextVar("active_project", default=PROJECT)

def selected_project(project_id=""):
    if not project_id:
        return ACTIVE_PROJECT.get()
    match = next((p for p in PROJECT_OPTIONS if p["id"].casefold() == project_id.casefold()), None)
    if not match:
        raise ValueError("Unknown approved project.")
    return (match["organization"], match["name"], match["team"])


def today():
    return date(2026, 12, 7) if MODE == "demo" else date.today()


def fixture(name):
    return json.loads((ROOT / "fixtures" / (name + ".json")).read_text(encoding="utf8"))


if MODE not in ("demo", "azure"):
    raise RuntimeError("DATA_MODE must be demo or azure")
if MODE == "azure" and os.getenv("ADO_DATA_APPROVED") != "true":
    raise RuntimeError("Set ADO_DATA_APPROVED=true only after approving local processing and Atlas vector queries.")
