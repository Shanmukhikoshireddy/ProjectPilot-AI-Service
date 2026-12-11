from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODEL_ID = "sentence-transformers/all-MiniLM-L6-v2"
REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
DIMENSIONS = 384
ENCODER_ID = f"{MODEL_ID}@{REVISION}:masked-mean-v1"


class ServiceUnavailable(RuntimeError):
    pass


import os, json
from datetime import date
from dotenv import load_dotenv

load_dotenv(ROOT / ".env")
MODE = os.getenv("DATA_MODE", "demo")
assert MODE in ("demo", "azure")
PROJECT = [os.getenv("ADO_" + k, "") for k in ("ORGANIZATION", "PROJECT", "TEAM")]
SCOPE = "demo" if MODE == "demo" else json.dumps(PROJECT)


def today():
    return date(2026, 12, 7) if MODE == "demo" else date.today()


def fixture(name):
    return json.loads((ROOT / "fixtures" / (name + ".json")).read_text(encoding="utf8"))


if MODE not in ("demo", "azure"):
    raise RuntimeError("DATA_MODE must be demo or azure")
if MODE == "azure" and os.getenv("ADO_DATA_APPROVED") != "true":
    raise RuntimeError("Set ADO_DATA_APPROVED=true only after approving local processing and Atlas vector queries.")
