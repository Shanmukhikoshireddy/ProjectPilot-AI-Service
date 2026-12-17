"""Local sprint commitments. All writes go to ProjectPilot MongoDB."""

import json
from datetime import datetime, timezone, timedelta
from uuid import uuid4
from typing import Literal
from hashlib import sha256
from secrets import token_urlsafe, compare_digest
from fastapi import HTTPException
from pydantic import BaseModel, Field, ConfigDict
from pymongo.errors import DuplicateKeyError
from .config import selected_project, today
from .store import db

WAITING = ("Pending", "Clarification")
ACTIVE = (*WAITING, "Accepted")


def now():
    return datetime.now(timezone.utc)


def ledger(sid):
    key = json.dumps([*selected_project(), sid])
    doc = db.local_offers.find_one({"_id": key}) or {
        "_id": key,
        "version": 0,
        "rows": [],
    }
    for o in doc["rows"]:
        if o["status"] in WAITING and (
            o["expires"] <= now().isoformat() or o["deadline"] < str(today())
        ):
            o["status"] = "Expired"
    return doc


def commit(doc):
    version = doc["version"]
    doc["version"] += 1
    try:
        result = db.local_offers.replace_one(
            {"_id": doc["_id"], "version": version}, doc, upsert=version == 0
        )
        if result.matched_count or result.upserted_id is not None:
            return
    except DuplicateKeyError:
        pass
    raise HTTPException(409, "Another offer changed. Refresh and retry.")


def public(rows):
    return [{k: v for k, v in o.items() if k not in ("digest", "recipientEmail")} for o in rows]


def apply_load(people, rows):
    for p in people:
        current = [
            o for o in rows if o["recipient"] == p["id"] and o["status"] in ACTIVE
        ]
        p["held"] = sum(o["effort"] for o in current if o["status"] in WAITING)
        p["localHours"] = sum(o["effort"] for o in current if o["status"] == "Accepted")
        p["storyCount"] = p.get("assignedCount", 0) + len(
            {
                o["key"]
                for o in rows
                if o["recipient"] == p["id"] and o["status"] in (*ACTIVE, "Completed")
            }
        )
        if p["net"] is not None:
            p["net"] -= p["held"] + p["localHours"]
    return people


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    action: Literal["Accept", "Decline", "Ask", "Reply", "Cancel", "Complete"]
    message: str = Field("", max_length=500)
    code: str = Field("", max_length=100)


def create(doc, x, q, person):
    if any(
        o["key"] == x["id"] and o["stream"] == q.stream and o["status"] in ACTIVE
        for o in doc["rows"]
    ):
        raise HTTPException(
            409, "This responsibility already has an offer or commitment."
        )
    if person["reasons"] or person["net"] is None or person["net"] < q.effort:
        raise HTTPException(409, "Resolve capacity and role checks first.")
    code = token_urlsafe(16)
    at = now()
    row = dict(
        ref=uuid4().hex,
        key=x["id"],
        title=x["title"],
        details=x.get("details"),
        revision=x.get("revision"),
        recipient=person["id"],
        recipientEmail=(person.get("email") or "").strip().casefold(),
        name=person["name"],
        effort=q.effort,
        stream=q.stream,
        deadline=str(q.deadline),
        note=q.note,
        status="Pending",
        at=at.isoformat(),
        expires=(at + timedelta(hours=q.responseHours)).isoformat(),
        basis=person["basis"],
        matched=person["matched"],
        messages=[],
        digest=sha256(code.encode()).hexdigest(),
    )
    doc["rows"].append(row)
    commit(doc)
    return dict(ref=row["ref"], code=code)


def respond(doc, o, q, recheck, *, authorized=False):
    action = q.action
    if not authorized and action in ("Accept", "Decline", "Ask") and not compare_digest(
        sha256(q.code.encode()).hexdigest(), o["digest"]
    ):
        raise HTTPException(
            403, "Enter the private response code provided by the manager."
        )
    if action in ("Ask", "Reply", "Decline") and not q.message:
        raise HTTPException(422, "Please enter a question, reply or reason.")
    transitions = {
        "Pending": {
            "Ask": "Clarification",
            "Accept": "Accepted",
            "Decline": "Declined",
            "Cancel": "Cancelled",
        },
        "Clarification": {
            "Reply": "Pending",
            "Decline": "Declined",
            "Cancel": "Cancelled",
        },
        "Accepted": {"Complete": "Completed"},
    }
    state = transitions.get(o["status"], {}).get(action)
    if not state:
        raise HTTPException(409, "Offer expired or changed. Refresh the inbox.")
    if action == "Accept":
        recheck(o)
    o["status"] = state
    o["messages"].append(dict(action=action, text=q.message, at=now().isoformat()))
    commit(doc)
    return dict(status=state)
