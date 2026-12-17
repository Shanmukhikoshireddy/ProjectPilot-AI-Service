"""Project-only configuration. Never promote roster membership through role edits."""

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from fastapi import HTTPException
from .config import selected_project, MODE
from .store import read


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["Developer", "QA", "Product Owner", "Unconfirmed"] = "Unconfirmed"
    tracks: list[
        Literal["Frontend", "Python", "Java", "AI/ML", "DevOps", "React", "Angular"]
    ] = Field(default_factory=list)
    enabled: bool = True


class Settings(BaseModel):
    target: int = Field(3, ge=1, le=100)
    model_config = ConfigDict(extra="forbid")
    backend: Literal["", "Python", "Java"] = ""
    frontend: Literal["", "React", "Angular"] = ""


class Update(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profiles: dict[str, Profile]
    settings: Settings
    revision: int = 0


def configuration():
    return read("team_config").get(
        "active", dict(settings=Settings().model_dump(), profiles={}, revision=0)
    )


def assign_profiles(roster):
    cfg = configuration()
    template = {}
    if tuple(x.casefold() for x in selected_project()) == (
        "mantix",
        "thermal ai",
        "thermal ai team",
    ):
        import json
        from pathlib import Path

        template = json.loads(
            Path(__file__).with_name("thermal_roles.json").read_text()
        )
    for person in roster:
        key = person.pop("_employee_key", None)
        if not key:
            person["profile"] = Profile(enabled=False).model_dump()
            continue
        profile = cfg["profiles"].get(key, template.get(key, {}))
        person["profile"] = Profile(**profile).model_dump()
        person["configured"] = key in cfg["profiles"]
        person["mapped"] = not person["id"].startswith("company:")
    return roster


def persist(q):
    from .company import team, employee_key
    from .store import db
    from pymongo.errors import DuplicateKeyError
    import json

    if MODE != "azure":
        raise HTTPException(403, "Azure workspace required")
    verified = {
        m["azure_id"]: employee_key(m["employee"]) for m in team() if m["verified"]
    }
    if set(q.profiles) - set(verified) or len(set(verified.values())) != len(verified):
        raise HTTPException(
            409, "Team identity changed or ambiguous. Refresh before saving."
        )
    cfg = configuration()
    if q.revision != cfg["revision"]:
        raise HTTPException(409, "Configuration changed. Refresh first.")
    for uid, p in q.profiles.items():
        if p.role != "Developer":
            p.tracks = []
        if set(p.tracks) & {"React", "Angular"} and "Frontend" not in p.tracks:
            raise HTTPException(422, "Select Frontend for React or Angular.")
        cfg["profiles"][verified[uid]] = p.model_dump()
    cfg.update(settings=q.settings.model_dump(), revision=q.revision + 1)
    scope = json.dumps(selected_project())
    key = {"scope": scope, "key": "active"}
    try:
        if q.revision == 0:
            db.team_config.insert_one(dict(key, _id=scope, data=cfg))
        elif not db.team_config.update_one(
            {**key, "data.revision": q.revision}, {"$set": {"data": cfg}}
        ).matched_count:
            raise HTTPException(409, "Configuration changed. Refresh first.")
    except DuplicateKeyError:
        raise HTTPException(409, "Configuration changed. Refresh first.") from None
    return {"revision": cfg["revision"]}


def workload(people, rows):
    for p in people:
        tasks = [
            r
            for r in rows
            if r.get("assignee") == p["id"]
            and r["kind"].lower() == "task"
            and r["state"].lower() not in ("closed", "done", "removed")
        ]
        known = [
            r["remaining"]
            for r in tasks
            if isinstance(r.get("remaining"), (int, float)) and r["remaining"] >= 0
        ]
        p["assignedCount"] = len(
            {
                r["id"]
                for r in rows
                if r.get("assignee") == p["id"]
                and r.get("kind", "").lower()
                in ("story", "user story", "product backlog item", "bug")
                and r.get("state", "").lower() != "removed"
            }
        )
        p["adoWork"] = (
            dict(tasks=len(tasks), hours=sum(known), missing=len(tasks) - len(known))
            if p.get("mapped")
            else None
        )
        if (
            p.get("mapped")
            and p.get("net") is not None
            and sum(known) > (p["plan"]["work"] or 0)
        ):
            p["net"] = None
            p["capacityConflict"] = True
    return people
