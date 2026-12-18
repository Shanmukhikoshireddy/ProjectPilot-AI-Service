import re
from datetime import UTC, date, datetime
from uuid import uuid4

from fastapi import BackgroundTasks, FastAPI, HTTPException, Response
from fastapi import Request as FastRequest
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .auth import (
    create_session,
    find_user,
    public_user,
    request_password_reset,
    reset_password,
    session_user,
    upsert_user,
)
from .config import (
    ACTIVE_PROJECT,
    ADO_WRITEBACK_ENABLED,
    MODE,
    PROJECT_OPTIONS,
    selected_project,
    today,
)
from .notifications import notify_offer
from .observations import collect_observations, list_observations, observation_config
from .observations import context as observation_context
from .planning import analyze, dates, risk, roster
from .providers import items, sprints
from .rag import answer as rag_answer
from .rag import chats as rag_chats
from .rag import create_chat as rag_create_chat
from .rag import delete_chat as rag_delete_chat
from .rag import documents as rag_documents
from .rag import history as rag_history
from .rag import save_document, save_history
from .store import read, save

app = FastAPI()
origins = ["http://localhost:3000", "http://127.0.0.1:3000"]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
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
        token = ACTIVE_PROJECT.set(
            selected_project(
                req.query_params.get("project") or req.headers.get("x-project", "")
            )
        )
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


class RagDocument(Input):
    name: str = Field(min_length=1, max_length=180)
    content: str = Field(min_length=1, max_length=2_000_000)


class RagQuestion(Input):
    question: str = Field(min_length=2, max_length=4000)
    history: list[dict] = Field(default_factory=list, max_length=12)
    chat_id: str | None = Field(default=None, max_length=80)


def logged_user(req: FastRequest):
    user = session_user(req.cookies.get("pp_session"))
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


@app.post("/auth/signup")
def signup(q: Credentials):
    import os

    if (
        q.email.strip().casefold()
        == os.getenv("MANAGER_EMAIL", "pawan.p@enggis.com").strip().casefold()
    ):
        raise HTTPException(409, "Account unavailable.")
    if len(q.password) < 12:
        raise HTTPException(422, "Use at least 12 characters.")
    if "@" not in q.email:
        raise HTTPException(422, "Enter a valid email address.")
    if read("users").get(q.email.strip().casefold()):
        raise HTTPException(409, "An account already exists for this email.")
    return upsert_user(q.email, q.password, q.name, "developer")


class ForgotPassword(Input):
    email: str = Field(min_length=5, max_length=254)


class ResetPassword(Input):
    token: str = Field(min_length=32, max_length=128)
    password: str = Field(min_length=12, max_length=200)


@app.post("/auth/forgot-password")
def forgot(q: ForgotPassword, background: BackgroundTasks):
    import json

    from .config import SCOPE

    background.add_task(
        request_password_reset,
        q.email,
        SCOPE if MODE == "demo" else json.dumps(selected_project()),
    )
    return {"ok": True}


@app.post("/auth/reset-password")
def reset(q: ResetPassword):
    if not reset_password(q.token, q.password):
        raise HTTPException(400, "Invalid or expired reset link.")
    return {"ok": True}


@app.post("/auth/login")
def login(q: Credentials, response: Response):
    user = find_user(q.email, q.password)
    if not user:
        raise HTTPException(401, "Email or password is incorrect.")
    response.set_cookie(
        "pp_session",
        create_session(user),
        httponly=True,
        samesite="lax",
        max_age=604800,
    )
    return public_user(user)


@app.get("/auth/me")
def me(req: FastRequest):
    return logged_user(req)


@app.post("/auth/logout")
def logout(response: Response):
    response.delete_cookie("pp_session")
    return {"ok": True}


@app.get("/rag/documents")
def rag_list(req: FastRequest):
    logged_user(req)
    return rag_documents()


@app.get("/rag/history")
def rag_chat_history(req: FastRequest):
    user = logged_user(req)
    return rag_history(user["email"], req.query_params.get("chat_id"))


@app.get("/rag/chats")
def rag_chat_list(req: FastRequest):
    user = logged_user(req)
    return rag_chats(user["email"])


@app.post("/rag/chats")
def rag_chat_create(req: FastRequest):
    user = logged_user(req)
    return rag_create_chat(user["email"])


@app.delete("/rag/chats/{chat_id}")
def rag_chat_delete(chat_id: str, req: FastRequest):
    user = logged_user(req)
    if not rag_delete_chat(user["email"], chat_id):
        raise HTTPException(404, "Chat not found.")
    return {"ok": True, "chat_id": chat_id}


@app.post("/rag/documents")
def rag_upload(q: RagDocument, req: FastRequest):
    user = logged_user(req)
    if user["role"] != "manager":
        raise HTTPException(403, "Only the manager can upload project documents.")
    return save_document(q.name, q.content)


@app.get("/observations")
def observations_list(req: FastRequest):
    logged_user(req)
    return {"config": observation_config(), "observations": list_observations()}


@app.post("/observations/refresh")
def observations_refresh(req: FastRequest):
    user = logged_user(req)
    if user["role"] != "manager":
        raise HTTPException(
            403, "Only the manager can refresh approved application observations."
        )
    rows = collect_observations()
    return {"config": observation_config(), "observations": rows, "count": len(rows)}


@app.post("/rag/chat")
def rag_chat(q: RagQuestion, req: FastRequest):
    user = logged_user(req)
    options = sprints()
    sprint = next(
        (s for s in options if s["start"] <= str(today()) <= s["end"]), options[0]
    )
    sprint_reference = re.search(
        r"\bsprint[- ]\d{2}-\d{2}\b", q.question, re.IGNORECASE
    )
    if sprint_reference:
        sprint = next(
            (
                s
                for s in options
                if s["name"].casefold()
                == sprint_reference.group(0).replace(" ", "-").casefold()
            ),
            sprint,
        )
    project = selected_project()[1]
    chat_id = q.chat_id or rag_create_chat(user["email"])["id"]
    previous = rag_history(user["email"], chat_id)
    try:
        from .company import timesheet_context

        timesheets = timesheet_context(
            user["email"],
            include_all=user["role"] == "manager",
            start=sprint["start"],
            end=sprint["end"],
        )
    except HTTPException:
        timesheets = []
    rows = items(sprint)
    observations = observation_context(q.question)
    assignment_question = bool(
        re.search(
            r"\b(my|mine|assigned|assignment|user stories?|tasks?)\b",
            q.question,
            re.IGNORECASE,
        )
    )
    if user["role"] == "developer" and assignment_question:
        email = user["email"].casefold()
        assigned_rows = []
        for row in rows:
            if row.get("kind", "").casefold() == "task":
                if (row.get("assignee_email") or "").casefold() == email:
                    assigned_rows.append(row)
                continue
            matching_children = [
                child
                for child in row.get("children", [])
                if (child.get("assignee_email") or "").casefold() == email
            ]
            if (
                row.get("assignee_email") or ""
            ).casefold() == email or matching_children:
                assigned_rows.append(dict(row, children=matching_children))
        if re.search(r"user stor", q.question, re.IGNORECASE):
            assigned_rows = [
                row
                for row in assigned_rows
                if row.get("kind", "").casefold() not in {"task", "bug"}
            ]
        rows = assigned_rows
    rag_question = f"Authenticated user: {user.get('name') or user['email']}\nUser question: {q.question}"
    if not observations:
        rag_question += "\nNo matching approved-application observation snapshot is available. Do not claim that the deployed application implements the feature. State that deployment evidence is unavailable and separate Azure requirements/test cases from runtime evidence."
    if assignment_question and user["role"] == "developer":
        rag_question += "\nThis is a strict assignment lookup. List only items in the filtered Azure assignment evidence; if it is empty, say no matching Azure assignments were found."
    result = rag_answer(
        rag_question, rows, project, sprint["name"], previous, timesheets, observations
    )
    conversation = previous + [
        {"role": "user", "text": q.question},
        {
            "role": "assistant",
            "text": result["answer"],
            "sources": result.get("sources", []),
        },
    ]
    save_history(user["email"], chat_id, conversation)
    result["history"] = conversation[-40:]
    result["chat_id"] = chat_id
    return result


@app.get("/developer/work")
def developer_work(req: FastRequest, sid: str = "all"):
    user = logged_user(req)
    if user["role"] != "developer":
        raise HTTPException(403, "This view is for developer accounts.")
    if sid == "all":
        from .providers import assigned_items
        from .workspace_reads import together

        sprint_rows, rows = together(sprints, lambda: assigned_items(user["email"]))
        sprint = {"name": "All sprints and backlog"}
    else:
        sprint_rows = sprints()
        sprint = find(sprint_rows, sid)
        rows = items(sprint)
    email = user["email"].casefold()
    overrides = read("task_hours")
    result = []
    for story in rows:
        # Tasks are rendered inside their parent story in the developer view.
        if story.get("kind", "").casefold() == "task":
            continue
        children = [
            child
            for child in story.get("children", [])
            if (child.get("assignee_email") or "").casefold() == email
        ]
        if (story.get("assignee_email") or "").casefold() == email or children:
            for child in children:
                child["hours"] = overrides.get(
                    f"{email}:{child['id']}", child.get("remaining") or 8
                )
            result.append(
                dict(
                    story,
                    children=children,
                    assigned_hours=sum(float(c["hours"]) for c in children),
                )
            )
    return {
        "user": user,
        "stories": result,
        "project": selected_project()[1],
        "sprint": sprint.get("name", ""),
        "options": sprint_rows,
        "sid": sid,
    }


class TaskHours(Input):
    hours: float = Field(ge=0, le=200)


@app.post("/developer/tasks/{item_id}/hours")
def update_task_hours(item_id: str, q: TaskHours, req: FastRequest):
    user = logged_user(req)
    if user["role"] != "developer":
        raise HTTPException(403, "Developer accounts only.")
    save("task_hours", f"{user['email']}:{item_id}", q.hours)
    return {"id": item_id, "hours": q.hours}


from .team_roles import Update, configuration, persist, workload


@app.post("/team-config")
def update_team(payload: Update):
    return persist(payload)


@app.get("/workspace")
def workspace(req: FastRequest, sid: str = "", backlog_view: bool = False):
    user = logged_user(req)
    if user["role"] != "manager":
        raise HTTPException(403, "Developer accounts use the developer workspace.")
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
    from .workspace_reads import together
    raw_items, members = together(lambda: items(s), lambda: roster(s))
    rows = list(map(risk, raw_items))
    backlog_rows = []
    if MODE == "azure":
        from .providers import backlog, eligible_story

        for row in rows:
            row["offerable"] = eligible_story(row)
        if backlog_view:
            backlog_rows = [
                dict(risk(row), offerable=eligible_story(row)) for row in backlog()
            ]
    cfg = configuration() if MODE == "azure" else {}
    people = workload(members, rows)
    history = []
    if MODE == "azure":
        history = local_flow.public(local_flow.ledger(s["id"])["rows"])
        local_flow.apply_load(people, history)
    return dict(
        history=history,
        settings=cfg.get("settings"),
        configRevision=cfg.get("revision"),
        mode=MODE,
        user=user,
        today=today(),
        projects=PROJECT_OPTIONS,
        project=selected_project()[1],
        options=options,
        s=s,
        days=dates(s),
        people=people,
        release=read("release").get(s["id"]),
        items=rows,
        backlog=backlog_rows,
        offers=(
            [o for o in history if o["status"] in local_flow.WAITING]
            if MODE == "azure"
            else [o for o in read("offers").values() if o["sid"] == s["id"]]
        ),
    )


@app.post("/release/{sid}")
def release(sid: str, q: Request):
    find(sprints(), sid)
    save("release", sid, str(q.deadline) if q.deadline else None)


@app.get("/weeks/{person}")
def weeks(person: str):
    if MODE == "azure":
        from .company import histories, team

        member = next(
            (m for m in team() if m["azure_id"] == person and m["verified"]), None
        )
        if not member:
            raise HTTPException(404, "Verified team member not found.")
        return [
            {
                "start": e["date"],
                "end": e["date"],
                "entries": [{"date": e["date"], "text": e["text"], "hours": None}],
            }
            for e in histories(member)
        ]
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
    current = read("plans").get(sid + person, {})
    values = current | q.model_dump(mode="json", exclude_unset=True)
    values["asof"] = str(today())
    save("plans", sid + person, values)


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
    if MODE == "azure" and not any(r["id"] == key for r in rows):
        from .providers import eligible_story, load_items

        if not key.isdecimal() or len(key) > 10:
            raise HTTPException(422, "Invalid story ID.")
        x = risk(find(load_items([int(key)]), key))
        if not eligible_story(x):
            raise HTTPException(409, "Story no longer New and unassigned. Refresh.")
    else:
        x = risk(find(rows, key))
    if MODE == "azure":
        from .providers import eligible_story

        x["offerable"] = eligible_story(x)
    if x.get("revision") != q.revision:
        raise HTTPException(409, "Story changed. Refresh first.")
    return s, x, rows, options


@app.post("/analysis/{sid}/{key}")
def analysis(sid: str, key: str, q: Request):
    s, x, rows, options = context(sid, key, q)
    from .recommendation_reasons import explain
    return explain(analyze(s, x, q, rows=rows, options=options), x)


@app.post("/offer/{sid}/{key}")
def offer(sid: str, key: str, q: Request):
    if MODE != "demo":
        raise HTTPException(403, "Azure offers are disabled.")
    s, x, _, _ = context(sid, key, q)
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
        at=datetime.now(UTC).isoformat(),
    )
    save("offers", key, row)
    saved = read("offers")[key]
    if any(saved[k] != v for k, v in payload.items()):
        raise HTTPException(409, "Another offer already exists.")
    notify_offer(person.get("email"), person["name"], x["title"], saved["ref"])
    return saved["ref"]


from . import local_offers as local_flow
from . import offer_mail


class Invitation(Request):
    stream: str = Field(min_length=1, max_length=40)
    responseHours: int = Field(24, ge=1, le=168)


def check_fit(sid, key, q):
    if not q.effort or not q.deadline or q.deadline < today():
        raise HTTPException(
            422,
            "Enter hours for this responsibility and a current or future sprint deadline.",
        )
    s, x, rows, options = context(sid, key, q)
    if not x["offerable"]:
        raise HTTPException(409, "Choose a New, unassigned User Story.")
    result = analyze(s, x, q, rows=rows, options=options)
    candidates = result["groups"].get(q.stream, []) + result["alternatives"].get(
        q.stream, []
    )
    return x, find(candidates, q.recipient)


@app.post("/local-offer/{sid}/{key}")
def invite(sid: str, key: str, q: Invitation, req: FastRequest):
    manager = logged_user(req)
    if manager["role"] != "manager":
        raise HTTPException(403, "Manager account required.")
    if MODE != "azure":
        raise HTTPException(403, "Use the Azure workspace for local commitments.")
    doc = local_flow.ledger(sid)
    x, person = check_fit(sid, key, q)
    options = sprints()
    for sprint in options:
        if sprint["id"] != sid and any(
            o["key"] == key
            and o["stream"] == q.stream
            and o["status"] in local_flow.ACTIVE
            for o in local_flow.ledger(sprint["id"])["rows"]
        ):
            raise HTTPException(
                409, "This responsibility is already planned in another sprint."
            )
    from .offer_content import details

    x = dict(x, details=details(x, find(options, sid).get("name", ""), manager["name"]))
    offer_mail.address(person)
    saved = local_flow.create(doc, x, q, person)
    return offer_mail.deliver(doc["rows"][-1], saved["code"])


def account(req, role):
    user = logged_user(req)
    if user["role"] != role or MODE != "azure":
        raise HTTPException(403, "Account cannot perform this action.")
    return user


@app.get("/developer/offers")
def developer_offers(req: FastRequest):
    user = logged_user(req)
    if user["role"] != "developer":
        raise HTTPException(403, "Developer account required.")
    return offer_mail.available(req, user) if MODE == "azure" else []


class Unlock(Input):
    code: str = Field(min_length=1, max_length=100)


@app.post("/developer/offers/{sid}/{ref}/open")
def unlock_offer(req: FastRequest, sid: str, ref: str, q: Unlock):
    offer_mail.verify(req, account(req, "developer"), sid, ref, q.code)
    return {"ok": True}


@app.post("/offer-email/{sid}/{ref}")
def resend_offer(req: FastRequest, sid: str, ref: str):
    account(req, "manager")
    return offer_mail.resend(sid, ref)


@app.post("/local-response/{sid}/{ref}")
def authenticated_response(req: FastRequest, sid: str, ref: str, q: local_flow.Action):
    if q.action in ("Accept", "Ask", "Decline"):
        digest = offer_mail.verify(req, account(req, "developer"), sid, ref)
        return reply(sid, ref, q, digest)
    account(req, "manager")
    return reply(sid, ref, q)


def reply(sid: str, ref: str, q: local_flow.Action, verified_digest=None):
    if MODE != "azure":
        raise HTTPException(403, "Azure workspace required.")
    doc = local_flow.ledger(sid)
    o = next((o for o in doc["rows"] if o["ref"] == ref), None)
    if not o:
        raise HTTPException(404, "Offer unavailable.")

    def recheck(row):
        revision = row["revision"]
        if ADO_WRITEBACK_ENABLED:
            from .providers import load_items

            current = find(load_items([int(row["key"])]), row["key"])
            recipient = (row.get("recipientEmail") or "").strip().casefold()
            if (
                recipient
                and (current.get("assignee_email") or "").strip().casefold()
                == recipient
            ):
                # Recover a previous successful Azure write whose local commit failed.
                row["azureAssigned"] = recipient
                return
            if current.get("revision") != revision:
                info = row.get("details") or {}
                unchanged = (
                    current.get("title") == row.get("title")
                    and "description" in info
                    and "criteria" in info
                    and current.get("description", "") == info["description"]
                    and current.get("criteria", "") == info["criteria"]
                )
                if not unchanged:
                    raise HTTPException(
                        409,
                        "Story requirements changed since this offer. Ask the manager to review and send an updated offer.",
                    )
                # Unrelated Azure edits must not invalidate unchanged story requirements.
                # context() still checks New/unassigned eligibility and this fresh revision.
                revision = current["revision"]
        request = Invitation(
            **{
                k: row[k]
                for k in ("recipient", "revision", "deadline", "effort", "stream")
            }
        )
        request.revision = revision
        _, person = check_fit(sid, row["key"], request)
        # This offer is already deducted from net. Avoid charging it twice.
        if (
            person["net"] is None
            or person["net"] < 0
            or any("shortfall" not in r for r in person["reasons"])
        ):
            raise HTTPException(
                409, "Capacity or role changed. Ask the manager to review."
            )
        # Validate first: assigning in Azure makes the story ineligible for a new offer.
        if ADO_WRITEBACK_ENABLED and not row.get("azureAssigned"):
            from .providers import azure

            azure("assign", iteration=row["key"], ids=row.get("recipientEmail"))
            row["azureAssigned"] = row.get("recipientEmail")

    if verified_digest is not None and verified_digest != o["digest"]:
        raise HTTPException(409, "Offer changed. Reopen it with the latest code.")
    return local_flow.respond(
        doc, o, q, recheck, authorized=verified_digest is not None
    )
