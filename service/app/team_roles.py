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
    rows = [
        {**row, "id": row.get("id") or f"temporary-{index}"}
        for index, row in enumerate(rows)
    ]
    from .store import read
    from .config import today

    overrides = (
        read("task_hours")
        if any(p.get("email") for p in people)
        else {}
    )

    default_hours = float(
        os.getenv("DEFAULT_ASSIGNED_ITEM_HOURS", "8")
    )

    closed_states = {"closed", "done", "removed", "resolved"}

    for p in people:
        email = (p.get("email") or "").strip().casefold()

        def belongs_to_person(item):
            assigned_email = (
                item.get("assignee_email") or ""
            ).strip().casefold()

            if email and assigned_email:
                return email == assigned_email

            return (
                bool(item.get("assignee"))
                and item["assignee"] == p["id"]
            )

        assigned = [
            r for r in rows
            if belongs_to_person(r)
            and r.get("state", "").casefold() not in closed_states
        ]

        # Avoid counting both parent and child effort.
        assigned_task_ids = {
            r["id"]
            for r in assigned
            if r.get("kind", "").casefold() == "task"
        }

        tasks = [
            r for r in assigned
            if r.get("kind", "").casefold() == "task"
            or not any(
                child.get("id") in assigned_task_ids
                for child in r.get("children", [])
            )
        ]

        # Story count for workload balancing.
        p["assignedCount"] = len({
            r["id"]
            for r in rows
            if belongs_to_person(r)
            and r.get("kind", "").casefold() in (
                "story",
                "user story",
                "product backlog item",
                "bug",
            )
            and r.get("state", "").casefold() != "removed"
        })

        known = []
        missing = 0

        for task in tasks:
            task_id = task.get("id", "")
            override_key = f"{email}:{task_id}"

            hours = overrides.get(
                override_key,
                task.get("remaining")
            )

            if (
                isinstance(hours, (int, float))
                and not isinstance(hours, bool)
                and hours >= 0
            ):
                known.append(hours)
            else:
                known.append(default_hours)
                missing += 1

        assigned_hours = round(sum(known), 2)

        p["adoWork"] = {
            "tasks": len(tasks),
            "hours": assigned_hours,
            "missing": missing,
        }

        p["assignedItems"] = len(tasks)
        p["assignedHours"] = assigned_hours

        plan = p.get("plan") or {}
        committed = plan.get("work")
        p["capacityConflict"] = False

        if committed is None and (
            p.get("mapped") or assigned
        ):
            committed = assigned_hours
            p["plan"] = dict(
                plan,
                work=assigned_hours
            )

        if (
            committed is not None
            and assigned_hours > committed
        ):
            p["net"] = None
            p["capacityConflict"] = True

        elif committed is None:
            p["net"] = None

        elif (
            plan.get("asof")
            and plan["asof"] != str(today())
        ):
            p["net"] = None

        elif p.get("gross") is not None:
            p["net"] = round(
                p["gross"]
                - (p.get("leave") or 0)
                - committed,
                2,
            )

    return people