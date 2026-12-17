from datetime import date, datetime, timezone
from uuid import uuid4
from fastapi import FastAPI, HTTPException, Response, Request as FastRequest
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field, ConfigDict
from .config import MODE, today, PROJECT_OPTIONS, ACTIVE_PROJECT, selected_project
from .providers import sprints, items
from .store import read, save
from .planning import dates, roster, risk, analyze
from .auth import find_user, create_session, session_user, upsert_user, public_user
from .notifications import notify_offer

app = FastAPI()
origins = ["http://localhost:3000", "http://127.0.0.1:3000"]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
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


class Credentials(Input):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=1, max_length=200)
    name: str = Field("", max_length=120)


def logged_user(req: FastRequest):
    user = session_user(req.cookies.get('pp_session'))
    if not user:
        raise HTTPException(401, 'Sign in to continue.')
    return user


@app.post('/auth/signup')
def signup(q: Credentials):
    if '@' not in q.email:
        raise HTTPException(422, 'Enter a valid email address.')
    if read('users').get(q.email.strip().casefold()):
        raise HTTPException(409, 'An account already exists for this email.')
    return upsert_user(q.email, q.password, q.name, 'developer')


@app.post('/auth/login')
def login(q: Credentials, response: Response):
    user = find_user(q.email, q.password)
    if not user:
        raise HTTPException(401, 'Email or password is incorrect.')
    response.set_cookie('pp_session', create_session(user), httponly=True, samesite='lax', max_age=604800)
    return public_user(user)


@app.get('/auth/me')
def me(req: FastRequest):
    return logged_user(req)


@app.post('/auth/logout')
def logout(response: Response):
    response.delete_cookie('pp_session')
    return {'ok': True}


@app.get('/developer/work')
def developer_work(req: FastRequest):
    user = logged_user(req)
    if user['role'] != 'developer':
        raise HTTPException(403, 'This view is for developer accounts.')
    sprint_rows = sprints()
    sprint = next((s for s in sprint_rows if s['start'] <= str(today()) <= s['end']), sprint_rows[0])
    rows = items(sprint)
    email = user['email'].casefold()
    overrides = read('task_hours')
    result = []
    for story in rows:
        # Tasks are rendered inside their parent story in the developer view.
        if story.get('kind', '').casefold() == 'task':
            continue
        children = [child for child in story.get('children', []) if (child.get('assignee_email') or '').casefold() == email]
        if (story.get('assignee_email') or '').casefold() == email or children:
            for child in children:
                child['hours'] = overrides.get(f"{email}:{child['id']}", child.get('remaining') or 8)
            result.append(dict(story, children=children, assigned_hours=sum(float(c['hours']) for c in children)))
    return {'user': user, 'stories': result}


class TaskHours(Input):
    hours: float = Field(ge=0, le=200)


@app.post('/developer/tasks/{item_id}/hours')
def update_task_hours(item_id: str, q: TaskHours, req: FastRequest):
    user = logged_user(req)
    if user['role'] != 'developer':
        raise HTTPException(403, 'Developer accounts only.')
    save('task_hours', f"{user['email']}:{item_id}", q.hours)
    return {'id': item_id, 'hours': q.hours}


from .team_roles import configuration, persist, Update, workload

@app.post("/team-config")
def update_team(payload: Update):
    return persist(payload)

@app.get("/workspace")
def workspace(req: FastRequest, sid: str = ""):
    user = logged_user(req)
    if user['role'] != 'manager':
        raise HTTPException(403, 'Developer accounts use the developer workspace.')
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
        user=user,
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
    s, x, rows, options = context(sid, key, q)
    if not x["offerable"]:
        raise HTTPException(409, "Story is owned, closed or ineligible.")
    person = find(analyze(s, x, q, rows=rows, options=options)["picks"], q.recipient)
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
    notify_offer(person.get("email"), person["name"], x["title"], saved["ref"])
    return saved["ref"]
