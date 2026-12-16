from datetime import date, datetime, timezone
from uuid import uuid4
from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field, ConfigDict
from .config import MODE, today, PROJECT_OPTIONS, ACTIVE_PROJECT, selected_project
from .providers import sprints, items
from .store import read, save
from .planning import dates, roster, risk, analyze

app = FastAPI()
origins = ["http://localhost:3000", "http://127.0.0.1:3000"]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["content-type", "X-Project"],
)


@app.middleware("http")
async def local(req, next_handler):
    if (
        req.client.host not in ("127.0.0.1", "::1", "testclient")
        or req.headers.get("origin", origins[0]) not in origins
    ):
        return Response(status_code=403)
    try:
        token = ACTIVE_PROJECT.set(selected_project(req.query_params.get("project") or req.headers.get("x-project", "")))
    except ValueError:
        return Response(status_code=422, content="Unknown approved project.")
    try:
        response = await next_handler(req)
    finally:
        ACTIVE_PROJECT.reset(token)
    response.headers["Cache-Control"] = "no-store"
    return response


def find(rows, key):
    for row in rows:
        if row["id"] == key:
            return row
    raise HTTPException(404, "Record unavailable. Refresh this sprint.")


class Input(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True, extra="forbid", allow_inf_nan=False
    )


class Request(Input):
    deadline: date | None = None
    effort: float | None = Field(None, gt=0, le=1000, multiple_of=0.25)
    recipient: str = ""
    revision: int | None = None
    note: str = Field("", max_length=500)


class Plan(Input):
    scheduled: date | None = None
    source: str = Field("Synthetic sprint commitments", max_length=100)
    work: float | None = Field(None, ge=0, le=2000)
    leave: list[date]
    holidays: list[date]


class Story(Input):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=4, max_length=2500)
    criteria: str = Field(max_length=1000)
    kind: str = Field(pattern="^(Bug|Story)$")


from .team_roles import configuration, persist, Update, workload

@app.post("/team-config")
def update_team(payload: Update):
    return persist(payload)

@app.get("/workspace")
def workspace(sid: str = ""):
    options = sprints()
    if not options:
        raise HTTPException(404, "No team iterations found.")
    s = (
        find(options, sid)
        if sid
        else next(
            (r for r in options if r["start"] <= str(today()) <= r["end"]), options[0]
        )
    )
    rows=list(map(risk,items(s)))
    cfg=configuration() if MODE=="azure" else {}
    return dict(
        settings=cfg.get("settings"),configRevision=cfg.get("revision"),
        mode=MODE,
        today=today(),
        projects=PROJECT_OPTIONS,
        project=selected_project()[1],
        options=options,
        s=s,
        days=dates(s),
        people=workload(roster(s),rows),
        release=read("release").get(s["id"]),
        items=rows,
        offers=[o for o in read("offers").values() if o["sid"] == s["id"]],
    )


@app.post("/release/{sid}")
def release(sid: str, q: Request):
    find(sprints(), sid)
    save("release", sid, str(q.deadline) if q.deadline else None)


@app.get("/weeks/{person}")
def weeks(person: str):
    if MODE == "azure":
        from .company import team, histories
        member = next((m for m in team() if m["azure_id"] == person and m["verified"]), None)
        if not member: raise HTTPException(404, "Verified team member not found.")
        return [{"start": e["date"], "end": e["date"], "entries": [{"date":e["date"], "text":e["text"], "hours":None}]} for e in histories(member)]
    return sorted(
        [w for w in read("weeks", "fiction").values() if w["developer"] == person],
        key=lambda w: w["start"],
    )


@app.post("/plan/{sid}/{person}")
def plan(sid: str, person: str, q: Plan):
    s = find(sprints(), sid)
    find(roster(s), person)
    if any(
        str(d) not in dates(s)
        for d in q.leave + q.holidays + ([q.scheduled] if q.scheduled else [])
    ):
        raise HTTPException(422, "Dates must be remaining weekdays.")
    save("plans", sid + person, dict(q.model_dump(mode="json"), asof=str(today())))


@app.post("/manual/{sid}")
def manual(sid: str, q: Story):
    if MODE != "demo":
        raise HTTPException(403, "Demo only.")
    find(sprints(), sid)
    key = uuid4().hex[:10]
    save(
        "manual",
        key,
        dict(
            q.model_dump(),
            id=key,
            sprint=sid,
            state="New",
            owned=False,
            critical=False,
            urgent=False,
            blocked=False,
            created=str(today()),
            effort=None,
        ),
    )
    return key


def context(sid, key, q):
    options = sprints()
    s = find(options, sid)
    rows = items(s)
    x = risk(find(rows, key))
    if x.get("revision") != q.revision:
        raise HTTPException(409, "Story changed. Refresh first.")
    return s, x, rows, options


@app.post("/analysis/{sid}/{key}")
def analysis(sid: str, key: str, q: Request):
    s,x,rows,options = context(sid,key,q)
    return analyze(s,x,q,rows=rows,options=options)


@app.post("/offer/{sid}/{key}")
def offer(sid: str, key: str, q: Request):
    if MODE != "demo": raise HTTPException(403,"Azure offers are disabled.")
    s, x, _, _ = context(sid, key, q)
    if not x["offerable"]:
        raise HTTPException(409, "Story is owned, closed or ineligible.")
    person = find(analyze(s, x, q)["picks"], q.recipient)
    payload = dict(q.model_dump(mode="json"), sid=sid, key=key)
    row = dict(
        payload,
        actor="Local manager",
        ref=uuid4().hex[:10],
        name=person["name"],
        snapshot=person,
        at=datetime.now(timezone.utc).isoformat(),
    )
    save("offers", key, row)
    saved = read("offers")[key]
    if any(saved[k] != v for k, v in payload.items()):
        raise HTTPException(409, "Another offer already exists.")
    return saved["ref"]
