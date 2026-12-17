"""Project-only configuration. Never promote roster membership through role edits."""

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from fastapi import HTTPException
from .config import selected_project, MODE, os
from .store import read


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["Developer", "QA", "Product Owner", "Unconfirmed"] = "Unconfirmed"
    tracks: list[
        Literal["Frontend", "Python", "Java", "AI/ML", "DevOps", "React", "Angular"]
    ] = Field(default_factory=list)
    enabled: bool = True


class Settings(BaseModel):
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
    from .store import read

    # Local task overrides are keyed by developer email. Keep the pure workload
    # calculation usable in read-only/test contexts that provide only Azure IDs.
    overrides = read("task_hours") if any(p.get("email") for p in people) else {}
    for p in people:
        assigned = [
            r
            for r in rows
            if ((p.get("email") and r.get("assignee_email")
                 and r["assignee_email"].casefold() == p["email"].casefold())
                or (not p.get("email") and r.get("assignee") == p["id"]))
            and r["state"].lower() not in ("closed", "done", "removed")
        ]
        email = (p.get("email") or "").casefold()
        child_assigned = {
            child["id"]
            for parent in rows
            for child in parent.get("children", [])
            if email and (child.get("assignee_email") or "").casefold() == email
        }
        # Azure exposes parent stories and child tasks. Prefer assigned child
        # tasks; count a parent only when no assigned child exists under it.
        tasks = [
            r for r in assigned
            if r.get("kind", "").casefold() == "task" or r["id"] not in child_assigned
        ]
        default_hours = float(os.getenv("DEFAULT_ASSIGNED_ITEM_HOURS", "8"))
        known = [
            overrides.get(f"{email}:{r.get('id', '')}", r.get("remaining"))
            if isinstance(overrides.get(f"{email}:{r.get('id', '')}", r.get("remaining")), (int, float))
            and overrides.get(f"{email}:{r.get('id', '')}", r.get("remaining")) >= 0
            else default_hours
            for r in tasks
        ]
        missing = sum(
            1 for r in tasks
            if not isinstance(overrides.get(f"{email}:{r.get('id', '')}", r.get("remaining")), (int, float))
        )
        assigned_hours = round(sum(known), 2)
        p["adoWork"] = dict(tasks=len(tasks), hours=assigned_hours, missing=missing)
        if p["plan"].get("work") is None:
            p["plan"] = dict(p["plan"], work=assigned_hours)
        p["assignedItems"] = len(tasks)
        p["assignedHours"] = assigned_hours
        if p.get("gross") is not None:
            p["net"] = round(p["gross"] - p["leave"] - (p["plan"].get("work") or 0), 2)
        if p.get("mapped") and assigned_hours > (p["plan"].get("work") or 0):
            p["net"] = None
            p["capacityConflict"] = True
    return people
