from datetime import date, timedelta
from fastapi import HTTPException
from .config import today, os, MODE
from .store import read
from . import search


def dates(s):
    if not s["start"] or not s["end"]:
        return []
    a = max(date.fromisoformat(s["start"]), today())
    return [
        str(day)
        for i in range((date.fromisoformat(s["end"]) - a).days + 1)
        if (day := a + timedelta(days=i)).weekday() < 5
    ]


def capacity_dates(s, from_today=False):
    if not s["start"] or not s["end"]:
        return []
    start = date.fromisoformat(s["start"])
    if from_today:
        start = max(start, today())
    holidays = {
        date.fromisoformat(value.strip())
        for value in os.getenv("PUBLIC_HOLIDAYS", "").split(",")
        if value.strip()
    }
    result = []
    for i in range((date.fromisoformat(s["end"]) - start).days + 1):
        day = start + timedelta(days=i)
        # Sunday and the second Saturday are non-working days.
        second_saturday = day.weekday() == 5 and 8 <= day.day <= 14
        if day.weekday() != 6 and not second_saturday and day not in holidays:
            result.append(str(day))
    return result


def roster(s, end=None, project=None, members=None):
    days = capacity_dates(s, from_today=end is not None)
    plans = read("plans")
    result = []
    if MODE == "azure":
        from .company import real_roster
        developers = real_roster(project, members) if members is not None else real_roster(project)
    else:
        developers = list(read("developers", "fiction").values())
    for d in developers:
        plan = plans.get(
            s["id"] + d["id"],
            dict(
                work=(
                    round((40 - (d["hours"] or 0)) * len(days) / 5, 2)
                    if d["hours"] != None
                    else None
                ),
                leave=[],
                holidays=[],
                asof=str(today()),
            ),
        )
        window = [x for x in days if not end or x <= end]
        off = set(plan["leave"] + plan["holidays"])
        gross = len(window) * 8
        leave = len(off.intersection(window)) * 8
        if (
            end
            and plan.get("scheduled")
            and plan["scheduled"] > end
            and plan["work"] is not None
        ):
            plan = dict(plan, work=0)
        net = (
            None
            if plan["work"] == None
            or plan["asof"] != str(today())
            or not s["start"]
            or not s["end"]
            else round(gross - leave - plan["work"], 2)
        )
        result.append(dict(d, plan=plan, gross=gross, leave=leave, net=net))
    return sorted(result, key=lambda x: x["name"])


def risk(x):
    x["closed"] = x["state"].lower() in os.getenv(
        "CLOSED_STATES", "closed,done,removed,resolved"
    ).lower().split(",")
    x["offerable"] = (
        not x["closed"]
        and not x["owned"]
        and x["state"].lower()
        in os.getenv(
            "OPEN_STATES", "new,active,open,to do,approved,committed,in progress"
        )
        .lower()
        .split(",")
        and x["kind"].lower()
        in os.getenv("OFFER_TYPES", "bug,story,user story,product backlog item")
        .lower()
        .split(",")
    )
    warnings = []
    if not x["closed"]:
        if x["critical"]:
            warnings.append("Critical severity · prioritize a fix and retest.")
        if x["blocked"]:
            warnings.append("Tagged blocked · identify the dependency owner.")
        if x["urgent"] and not x["owned"]:
            warnings.append("Priority 1 without an owner · compare developers.")
        if x["urgent"] and x["created"]:
            age = (today() - date.fromisoformat(x["created"])).days
            if age >= int(os.getenv("AGING_DAYS", 7)):
                warnings.append(f"Priority 1 created {age} days ago · check progress.")
    return dict(x, warnings=warnings)


RULES = {
    "Reporting": "totals discrepancy reconciliation dashboard ledger",
    "Data validation": "discrepancy totals incorrect mismatch",
    "Mobile development": "offline android mobile sync",
    "Accessibility": "keyboard accessibility reader",
    "API engineering": "static api endpoint",
    "Security": "permissions tenant security",
    "Payments": "checkout charge payments",
    "Release engineering": "deployment pipeline",
    "Search": "search",
}


def analyze(s, x, q, project=None, rows=(), options=()):
    end = str(q.deadline) if q.deadline else s["end"]
    if end and (end < s["start"] or s["end"] and end > s["end"]):
        raise HTTPException(422, "Choose a deadline within the sprint.")
    text = " ".join(x[k] for k in ("title", "description", "criteria"))[:4000]
    skills = [k for k, v in RULES.items() if any(w in text.lower() for w in v.split())]
    try:
        if MODE == "azure":
            from .matching import recommend
            return recommend(s,x,q,end,project,roster,search.encoder,rows,options)
        hits = search.retrieve(text)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            503,
            "Search unavailable. Check the approved data source and local model, then retry.",
        ) from None
    people = {d["id"]: d for d in roster(s, end, project)}
    rows = []
    for evidence, score in hits:
        d = people.get(evidence["developer"])
        if not d or score < 0.34:
            continue
        people.pop(evidence["developer"])
        growth = set(d["learning_goals"]) & set(skills)
        gaps = set(skills) - set(d["skills"])
        support = bool(growth & gaps)
        balance = (
            round(d["net"] - q.effort, 2) if d["net"] != None and q.effort else None
        )
        reasons = []
        if d["net"] == None:
            reasons.append("Confirm availability")
        if not q.effort:
            reasons.append("Confirm effort")
        if support and d["support"] != "Confirmed":
            reasons.append("Confirm mentoring")
        if balance != None and balance < 0:
            reasons.append(f"{-balance:g}h shortfall")
        rows.append(
            dict(
                d,
                evidence=evidence,
                balance=balance,
                gaps=sorted(gaps),
                growth=sorted(growth),
                learner=support,
                reasons=reasons,
                score=score
                + 0.06 * (len(skills) - len(gaps)) / max(1, len(skills))
                + 0.02 * bool(growth)
                + 0.01 * min(max(balance or 0, 0) / 8, 1),
            )
        )
    for d in people.values():
        rows.append(dict(d, evidence={'text': 'No relevant approved experience found. Confirm skills with the developer.', 'source': 'No matching evidence', 'date': ''}, balance=None, gaps=skills, growth=[], learner=False, reasons=['Confirm relevant experience', 'Confirm availability'] + (['Confirm effort'] if not q.effort else []), score=-1))
    rows.sort(key=lambda r: (-r["score"], r["id"]))
    guidance = {
        "Reporting": "Compare filters and time zones, then trace a sample row to the ledger. Which source is authoritative, and can the team access it?",
        "Mobile development": "Test offline edits, reconnect and replay. Which platforms and conflict rules must be supported?",
        "Accessibility": "Check focus order and labels. Which devices and assistive technologies must pass?",
        "Payments": "Trace retries in a test environment. Can the team access provider test records?",
        "API engineering": "Compare a saved record with the response and rendered view. Which service owns the data?",
        "Release engineering": "Check deployment logs and rollback behavior. Which environments are affected?",
    }
    defect = x["kind"].lower() in ("bug", "defect")
    return dict(
        skills=skills,
        summary=("Investigate: " if defect else "Deliver: ") + x["title"],
        outcome=x["criteria"] or "Confirm success criteria with the product owner.",
        steps=(
            "Reproduce the issue, trace the affected flow, then retest. Root cause unknown."
            if defect
            else "Agree on scope, implement the change and verify the outcome."
        ),
        question=next(
            (guidance[k] for k in skills if k in guidance),
            "Which environments, data sources or other teams are needed?",
        ),
        picks=[r for r in rows if not r["reasons"]][:3],
        others=[r for r in rows if r["reasons"]] + [r for r in rows if not r["reasons"]][3:],
    )
