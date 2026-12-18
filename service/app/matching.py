"""Read-only Azure recommendations. Cache vectors only, never eligibility or source text."""

from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import logging
import re
from threading import Lock
from time import monotonic
import numpy as np

FEATURES = {
    "File import": r"upload|file import|import .{0,35}(image|photo|file)|file handling",
    "Image pairing": r"pairing|paired images|thermal.{0,25}(visual|optical)",
    "Asset mapping": r"asset|equipment mapping",
    "File integrity": r"checksum|integrity|unmodified|original file",
    "Context data": r"ambient temperature|load/current|metadata",
    "Reporting": r"dashboard|report|export|reconcil",
    "Access control": r"permission|login|access control|authentication",
    "Synchronization": r"offline|sync",
    "Ticket workflow": r"ticket|scheduling",
    "Payments": r"payment|checkout",
    "Accessibility": r"accessibility|screen reader",
}
ROLES = {
    "Frontend": r"frontend|front.end|\bfe\b|\bui\b|react|angular|typescript|preview|component|form\b|picker|select asset|drag and drop",
    "Backend": r"backend|back.end|\bbe\s*[-|:]|\bapis?\b|fastapi|python|database|storage|validation|ingestion|original file|server",
    "QA": r"\bqa\b|test(ing|s| cases)?\b|regression|pytest|verify|verification",
    "AI/ML": r"segmentation|yolo|model training|machine learning|inference|defect detection",
    "DevOps": r"deployment|pipeline|docker|kubernetes",
}


def labels(text, rules):
    return {
        name
        for name, pattern in rules.items()
        if name.casefold() in text.casefold() or re.search(pattern, text, re.I)
    }


def scope(item):
    body = " ".join(item.get(k) or "" for k in ("title", "description", "criteria"))
    body = re.split(
        r"unit test code coverage|code reviewed and merged", body, flags=re.I
    )[0]
    features = labels(body, FEATURES)
    roles = labels(body, ROLES)
    if item["kind"].lower() != "task":
        for child in item.get("children", []):
            if child["kind"] == "Task":
                roles.update(set(scope(child)[2]) - {"Implementation"})
    for role, patterns in TECH.items():
        if any(re.search(pattern, body, re.I) for pattern in patterns.values()):
            roles.add(role)
    if (
        item["kind"].lower() == "task"
        and re.search(r"sanity|unit test|developer test|smoke test", body, re.I)
        and not re.search(r"^QA\b|regression|QA sanity", body, re.I)
    ):
        roles.discard("QA")
    prefix = re.match(r"^\s*(BE|FE|QA)\s*[-|:]", item["title"], re.I)
    if item["kind"].lower() == "task" and prefix:
        roles = [{"BE": "Backend", "FE": "Frontend", "QA": "QA"}[prefix[1].upper()]]
    if item["kind"].lower() != "task":
        if features & {"File import", "Ticket workflow"}:
            roles.update(["Frontend", "Backend"])
        roles.add("QA")
        if roles == {"QA"}:
            roles.add("Implementation")
    return body[:4000], features, sorted(roles or {"Implementation"})


_cache = OrderedDict()
_lock = Lock()


def vectors(encoder, namespace, texts):
    keys = [sha256(repr((namespace, t)).encode()).digest() for t in texts]
    with _lock:
        found = {k: _cache[k] for k in keys if k in _cache}
        missing = {k: t for k, t in zip(keys, texts) if k not in found}
        if missing:
            for k, v in zip(
                missing, encoder.encode_many(list(missing.values())), strict=True
            ):
                found[k] = _cache[k] = np.asarray(v, dtype=np.float32)
                if len(_cache) > 8192:
                    _cache.popitem(last=False)
    return [found[k] for k in keys]


def histories_for(members, reader):
    with ThreadPoolExecutor(max_workers=4) as pool:
        return [
            row
            for rows in pool.map(reader, [m for m in members if m["verified"]])
            for row in rows
        ]


TECH = {
    "Backend": {
        "Python": r"\b(python|fastapi|django|flask)\b",
        "Java": r"\bjava\b|spring boot",
    },
    "Frontend": {"React": r"\breact(?:\.js)?\b|next\.js", "Angular": r"\bangular\b"},
}


def technology(item, role):
    patterns = TECH.get(role, {})

    def detect(s):
        return {k for k, v in patterns.items() if re.search(v, s, re.I)}

    own = detect(item["title"] + " " + (item.get("description") or ""))
    linked = detect(
        " ".join(
            c["title"]
            for c in item.get("children", [])
            if c["kind"] == "Task" and not re.match(r"^(QA|Test)\b", c["title"], re.I)
        )
    )
    found = own or linked
    if len(found) > 1:
        return "Mixed"
    return next(iter(found), item.get("settings", {}).get(role.lower(), ""))


def blocked(profile, role, tech):
    if not profile["enabled"]:
        return "Disabled for this project"
    if profile["role"] != ("QA" if role == "QA" else "Developer"):
        return "Project role is " + profile["role"]
    if role == "QA":
        return ""
    tracks = set(profile["tracks"])
    if role == "Backend" and not tracks & {"Java", "Python"}:
        return "Backend specialization missing"
    if role not in ("Backend", "Implementation") and role not in tracks:
        return role + " specialization missing"
    if not tracks:
        return "Confirm specialization"
    if tech and tech != "Mixed" and tech not in tracks:
        if role == "Frontend" and not tracks & {"Angular", "React"}:
            return ""
        return "Requires " + tech
    return ""


def relevant(needs, role):
    if role == "Frontend":
        return needs - {"File integrity"} or needs
    if role == "Backend":
        return needs - {"Image pairing", "Accessibility"} or needs
    return needs


def suggest(entries):
    counts = {}
    for _, _, streams, e in entries:
        for label in (streams & {"Frontend", "AI/ML", "DevOps"}) | {
            key
            for patterns in TECH.values()
            for key, v in patterns.items()
            if re.search(v, e["text"], re.I)
        }:
            counts.setdefault(label, set()).add(e["text"].strip().casefold())
    return sorted(k for k, v in counts.items() if len(v) >= 2)


def rank(item, people, records, encoder, namespace, effort, verified):
    text, needs, roles = scope(item)
    people = [d for d in people if d.get("profile", {}).get("enabled", True)]
    records = [e for e in records if e["developer"] in verified and e["text"].strip()]
    query, *encoded = (
        vectors(encoder, namespace, [text] + [e["text"] for e in records])
        if records
        else (None,)
    )
    by_person = {}
    for e, v in zip(records, encoded):
        sim = float(np.dot(query, v))
        tags = labels(e["text"], FEATURES)
        streams = labels(e["text"], ROLES)
        by_person.setdefault(e["developer"], []).append((sim, tags, streams, e))
    groups = {role: [] for role in roles}
    others = []
    exclusions = {role: [] for role in roles}
    suggestions = {}
    for d in people:
        uid = d["id"]
        options = by_person.get(uid, [])[:]
        config = d.get("profile")
        if config and config["role"] == "Developer" and config["enabled"]:
            suggestions[uid] = suggest(options)
        prof = labels(" ".join(d["skills"]), FEATURES)
        tracks = labels(" ".join(d["skills"]), ROLES)
        if prof & needs:
            options.append(
                (
                    0,
                    prof,
                    tracks,
                    dict(
                        text=", ".join(d["skills"]), source="Recorded skills", date=""
                    ),
                )
            )
        misses = []
        for role in roles:
            tech = technology(item, role)
            reason = (
                "Verify identity"
                if uid not in verified
                else blocked(config, role, tech) if config else ""
            )
            required = relevant(needs, role)
            evidence = []
            seen = set()
            for sim, tags, streams, e in options:
                if reason:
                    break
                direct = role in streams or role == "Implementation"
                if not direct and not config and role not in tracks:
                    continue
                if (
                    config
                    and not direct
                    and streams
                    and role != "Implementation"
                    and e["source"] != "Recorded skills"
                ):
                    continue
                if role == "QA" and config and not direct:
                    continue
                overlap = tags & required
                if not overlap and (required or sim < 0.34):
                    continue
                key = e["text"].strip().casefold()
                if key in seen:
                    continue
                seen.add(key)
                evidence.append((len(overlap), direct, sim, overlap, e))
            if reason or (not evidence and not config):
                why = reason or "No relevant evidence found"
                misses.append(role + " · " + why)
                exclusions[role].append(dict(name=d.get("name", uid), reason=why))
                continue
            evidence.sort(key=lambda t: (t[1], t[0], t[2]), reverse=True)
            direct = any(t[1] for t in evidence)
            # Prefer role-specific evidence over broad topic mentions.
            selected = [t for t in evidence if t[1] == direct][:5]
            overlap = set().union(*(t[3] for t in selected))
            coverage = len(overlap) / max(1, len(required))
            semantic = max(0, min(1, max((t[2] for t in selected), default=0)))
            completed_count = sum(
                t[4]["source"].startswith("Completed ADO") for t in selected
            )
            score = round(
                30 * coverage
                + 25 * direct
                + 20 * min(completed_count / 2, 1)
                + 15 * semantic
                + 10 * min(len(selected) / 3, 1),
                1,
            )
            balance = (
                round(d["net"] - effort, 2) if d["net"] is not None and effort else None
            )
            reasons = []
            if not effort:
                reasons.append("Confirm effort")
            if d.get("capacityConflict"):
                reasons.append("Recorded work exceeds saved commitments")
            elif d["net"] is None:
                reasons.append("Confirm availability")
            if balance is not None and balance < 0:
                reasons.append(f"{-balance:g}h shortfall")
            if not config and not direct:
                reasons.append("Review workstream evidence")
            if not config and not overlap:
                reasons.append("Check functional fit")
            gaps = sorted(required - overlap - prof)
            if gaps and not config:
                reasons.append("Check " + ", ".join(gaps))
            if uid.startswith("company:") and not d.get("configured"):
                reasons.append("Confirm project inclusion in Team workload")
            if config and role == "Backend" and not tech:
                reasons.append("Confirm backend language")
            if tech == "Mixed":
                reasons.append("Select a technology-specific child task")
            elif config and tech and tech not in config["tracks"]:
                reasons.append("Confirm " + tech)
            groups[role].append(
                dict(
                    d,
                    score=score,
                    stream=role,
                    basis=(
                        "Related work"
                        if direct
                        and any(t[4]["source"] != "Recorded skills" for t in selected)
                        else "Transferable skills" if selected else "Project role"
                    ),
                    evidence=(
                        selected[0][4]
                        if selected
                        else dict(
                            source="Project configuration",
                            date="",
                            text="Role and specialization match. No similar work found in available records.",
                        )
                    ),
                    examples=[t[4] for t in selected],
                    balance=balance,
                    matched=sorted(overlap),
                    gaps=gaps,
                    reasons=reasons,
                    growth=[],
                    learner=False,
                )
            )
        if len(misses) == len(roles):
            others.append(
                dict(
                    d,
                    score=-1,
                    balance=None,
                    gaps=[],
                    growth=[],
                    learner=False,
                    evidence=dict(text="", source="", date=""),
                    reasons=misses,
                )
            )
    overall = {}
    alternatives = {}
    target = item.get("settings", {}).get("target", 3)

    def priority(row):
        count = row.get("storyCount", row.get("assignedCount", 0))
        net = row["net"]
        # Soft penalties preserve specialization. Unknown capacity cannot outrank a feasible plan.
        utilization = (
            0
            if net is None
            else max(0, 1 - net / max(row.get("gross", 0) - row.get("leave", 0), 1))
        )
        merit = (
            row["score"] * 0.45 - min(1, utilization) * 30 - min(count / target, 2) * 15
        )
        tie = sha256(
            (str(item.get("id", item["title"])) + "|" + row["id"]).encode()
        ).hexdigest()
        return (
            bool(row["reasons"]),
            row["balance"] is not None and row["balance"] < 0,
            -merit,
            tie,
        )

    for role, rows in groups.items():
        rows.sort(key=priority)
        for row in rows:
            overall.setdefault(row["id"], []).append((role, row))
        groups[role] = rows[:3]
        alternatives[role] = rows[3:]

    review = []
    for entries in overall.values():
        role, best = max(entries, key=lambda p: (not p[1]["reasons"], p[1]["score"]))
        review.append(dict(best, stream=role))
    review.sort(key=priority)
    for collection in [review, others, *groups.values(), *alternatives.values()]:
        for row in collection:
            row.pop("score", None)
    return dict(
        summary=item["title"],
        outcome=item.get("criteria", ""),
        skills=sorted(needs),
        steps="Compare experience for each workstream.",
        question="Confirm effort and capacity.",
        groups=groups,
        alternatives=alternatives,
        exclusions=exclusions,
        suggestions=suggestions,
        technologies={r: technology(item, r) for r in roles},
        contacts=[
            p["name"]
            for p in people
            if p.get("profile", {}).get("role") == "Product Owner"
            and p["profile"]["enabled"]
        ],
        assigned=item["owned"],
        picks=[r for r in review if not r["reasons"]][:3],
        others=[r for r in review if r["reasons"]]
        + [r for r in review if not r["reasons"]][3:]
        + others,
    )


def completed(rows, members, key):
    ids = {m["azure_id"] for m in members if m["verified"]}
    return [
        dict(
            developer=r["assignee"],
            text=r["title"],
            date=r["changed"],
            source="Completed ADO assignment #" + r["id"],
        )
        for r in rows
        if r["id"] != key
        and r["kind"].lower() == "task"
        and r["state"].casefold() in ("closed", "done")
        and r.get("assignee") in ids
        and r["title"].strip()
    ]


def recommend(s, x, q, end, project, roster, encoder, rows, options):
    from .company import team, histories
    from .config import selected_project, ENCODER_ID, today
    from .providers import items
    from fastapi import HTTPException

    log = logging.getLogger("uvicorn.error")
    start = monotonic()
    members = team() if project is None else team(project)
    people = roster(s, end, project, members)
    verified = {m["azure_id"] for m in members if m["verified"]}
    if any("profile" in p for p in people):
        from .team_roles import workload, configuration

        workload(people, rows)
        from .local_offers import apply_load, ledger

        apply_load(people, ledger(s["id"])["rows"])
        x = dict(x, settings=configuration()["settings"])
        active = {
            p["id"]
            for p in people
            if p["profile"]["enabled"] and p["profile"]["role"] in ("QA", "Developer")
        }
        members = [m for m in members if m["azure_id"] in active]
    records = histories_for(members, histories)
    records.extend(completed(rows, members, x["id"]))
    prior = [
        v
        for v in options
        if v["end"] and v["end"] < s["start"] and v["end"] < str(today())
    ]
    notes = []
    if prior:
        try:
            records.extend(
                completed(
                    items(max(prior, key=lambda v: v["end"]), project), members, x["id"]
                )
            )
        except HTTPException:
            notes.append(
                "Previous sprint evidence unavailable. Showing partial results."
            )
    mid = monotonic()
    result = rank(
        x,
        people,
        records,
        encoder,
        (selected_project(project), ENCODER_ID),
        q.effort,
        verified,
    )
    log.info(
        "Evidence %.2fs, matching %.2fs, entries %d",
        mid - start,
        monotonic() - mid,
        len(records),
    )
    return dict(result, notes=notes)
