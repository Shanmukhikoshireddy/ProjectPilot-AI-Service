"""Project-scoped, recipient-only offer delivery. No Azure writes."""
import json
import os
import re
import smtplib
import ssl
from email.message import EmailMessage
from hashlib import sha256
from secrets import compare_digest, token_urlsafe
from fastapi import HTTPException
from . import local_offers as flow
from .config import selected_project
from .store import db, read, save


def address(person):
    value = (person.get("email") or "").strip().casefold()
    if not re.fullmatch(r"[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}", value):
        raise HTTPException(409, "A valid company email is required before offering work.")
    return value


def send(row, code):
    env = os.getenv
    if env("EMAIL_ENABLED", "false").lower() != "true":
        return "Email disabled"
    user = env("SMTP_USERNAME")
    password = env("SMTP_PASSWORD")
    host = env("SMTP_HOST")
    if not all((host, user, password)):
        return "SMTP settings incomplete"
    try:
        message = EmailMessage()
        message["From"] = env("SMTP_FROM_EMAIL") or user
        message["To"] = row["recipientEmail"]
        from .offer_content import compose
        compose(message, row, code, env("PROJECTPILOT_URL", "").strip())
        with smtplib.SMTP(host, int(env("SMTP_PORT", "587")), timeout=10) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            smtp.login(user, password)
            smtp.send_message(message)
        return "Email accepted by mail server"
    except Exception:
        return "Email delivery unconfirmed"


def deliver(row, code):
    status = send(row, code)
    return dict(ref=row["ref"], delivery=status)


def resend(sid, ref):
    from .company import team, email_of
    doc = flow.ledger(sid)
    row = next((o for o in doc["rows"] if o["ref"] == ref), None)
    if not row or row["status"] not in flow.WAITING:
        raise HTTPException(409, "Refresh the inbox and choose a pending offer.")
    matches = [m for m in team() if m["verified"] and m["azure_id"] == row["recipient"]]
    if len(matches) != 1:
        raise HTTPException(409, "Confirm the recipient in the directory first.")
    email = address({"email": email_of(matches[0]["employee"])})
    if row.get("recipientEmail", email) != email:
        raise HTTPException(409, "Recipient email changed. Review the assignment.")
    from .offer_content import enrich
    enrich(doc, row, sid)
    code = token_urlsafe(16)
    row.update(recipientEmail=email, digest=sha256(code.encode()).hexdigest())
    flow.commit(doc)
    return deliver(row, code)


def available(req, user):
    token = req.cookies.get("pp_session")
    grants = read("sessions").get(token, {}).get("offerAccess", {})
    email = user["email"].strip().casefold()
    scope = list(selected_project())
    result = []
    prefix = json.dumps(scope)[:-1] + ", "
    for doc in db.local_offers.find({"_id": {"$regex": "^" + re.escape(prefix)},
                                      "rows.recipientEmail": email}, {"_id": 1}):
        key = json.loads(doc["_id"])
        if key[:-1] != scope:
            continue
        doc = flow.ledger(key[-1])
        for row in doc["rows"]:
            if row.get("recipientEmail") != email:
                continue
            if not row.get("details"):
                from .offer_content import enrich
                enrich(doc, row, key[-1])
            # Email is informational only. A signed-in recipient can review the
            # complete offer directly in the developer workspace; no email code
            # or separate unlock step is required.
            safe = dict(
                sid=key[-1], ref=row["ref"], status=row["status"], at=row["at"],
                key=row["key"], details=row.get("details"),
                changed=bool(row.get("details") and row["details"].get("revision") != row.get("revision")),
            )
            safe.update({k: row[k] for k in ("title", "stream", "deadline", "effort", "note", "messages", "expires")})
            result.append(safe)
    return sorted(result, key=lambda o:o["at"], reverse=True)


def verify(req, user, sid, ref, code=None):
    doc = flow.ledger(sid)
    row = next((r for r in doc["rows"] if r["ref"] == ref), None)
    if not row or row.get("recipientEmail") != user["email"].strip().casefold():
        raise HTTPException(404, "Offer unavailable.")
    if not row.get("details"):
        from .offer_content import enrich
        enrich(doc, row, sid)
        if row.get("details"):
            flow.commit(doc)
    return row["digest"]
