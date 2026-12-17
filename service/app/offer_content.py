"""Render the same offer facts in the inbox and both email formats."""
import re
from datetime import date, datetime, timezone, timedelta
from html import escape
from urllib.parse import urlsplit
from fastapi import HTTPException
from .config import selected_project


def details(item, sprint, manager=""):
    return dict(project=selected_project()[1], sprint=sprint, manager=manager,
                description=item.get("description") or "", criteria=item.get("criteria") or "",
                tasks=[dict(id=c["id"], title=c["title"], state=c.get("state",""))
                       for c in item.get("children", []) if c.get("kind","Task").lower()=="task"],
                revision=item.get("revision"))


def enrich(doc, row, sid):
    if row.get("details") or not str(row["key"]).isdecimal():
        return
    from .providers import load_items, sprints
    try:
        item = load_items([int(row["key"])])[0]
        sprint = next((s.get("name","") for s in sprints() if s["id"] == sid), "")
        row["details"] = details(item, sprint)
    except (HTTPException, IndexError):
        return


def compose(message, row, code, url):
    info = row.get("details") or {}
    project = info.get("project") or selected_project()[1]
    title = " ".join(row["title"].split())
    due = date.fromisoformat(row["deadline"]).strftime("%d %b %Y")
    expiry = datetime.fromisoformat(row["expires"]).astimezone(timezone(timedelta(hours=5,minutes=30)))
    respond = expiry.strftime("%d %b %Y, %I:%M %p IST")
    facts = [("Project",project),("Planning sprint",info.get("sprint")),("Offered by",info.get("manager")),
             ("Responsibility",row["stream"]),("Estimated effort",f"{row['effort']:g} h"),
             ("Work due",due),("Response window ends",respond)]
    facts = [(label,str(value)) for label,value in facts if value]
    intro = f"Hello {row['name']},"
    heading = f"#{row['key']} · {title}"
    summary = " ".join(info.get("description","").split())
    summary = summary[:297]+"…" if len(summary)>300 else summary
    instruction = "Sign in with this email address, open Offers and enter the code below to review the acceptance criteria. Accept, decline or ask a question before the response window closes or the work deadline, whichever comes first."
    parts=urlsplit(url)
    link=url.split("#")[0]+"#offers" if parts.scheme=="https" and parts.hostname and not parts.username else ""
    message["Subject"]=f"ProjectPilot | {project} | Review offer #{row['key']} · {title[:85]}"
    message.set_content("\n\n".join(x for x in [
        intro,"You have a new work offer.",heading,summary,
        "\n".join(f"{a}: {b}" for a,b in facts), instruction,
        "Private code for this offer: "+code, link,"Keep this code private. If you received this in error, contact your manager."] if x))
    rows="".join(f'<tr><td style="padding:8px 0;color:#526678">{escape(a)}</td><td align="right" style="padding:8px 0 8px 10px;font-weight:bold">{escape(b)}</td></tr>' for a,b in facts)
    button=f'<p style="margin:28px 0"><a href="{escape(link)}" style="color:white;background:#087769;padding:14px 20px;border-radius:8px;font-weight:bold;text-decoration:none">Review offer in ProjectPilot</a></p>' if link else ""
    message.add_alternative(f"""<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f0f5f6;color:#172c40;font:15px/1.55 Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" cellspacing="0" width="100%" style="max-width:600px;background:white;border:1px solid #dde6ea;border-radius:14px">
<tr><td style="padding:20px 26px;background:#103b40;color:white;border-radius:14px 14px 0 0;font-size:21px"><b>ProjectPilot</b> <span style="color:#86e6ce">AI</span></td></tr>
<tr><td style="padding:24px 26px;overflow-wrap:anywhere">
<div style="color:#087769;font-size:12px;letter-spacing:1.6px;font-weight:bold">WORK OFFER &nbsp; / &nbsp; RESPONSE REQUESTED</div>
<p>{escape(intro)} You have a new work offer.</p>
<h1 style="font-size:23px;line-height:1.3">{escape(heading)}</h1><p>{escape(summary)}</p>
<table width="100%" style="border-top:1px solid #dee7ea;border-bottom:1px solid #dee7ea;font-size:14px">{rows}</table>
<p>{escape(instruction)}</p>
<div style="padding:18px;background:#eaf8f4;border-radius:9px;text-align:center;color:#075c52">Private offer code<br><code style="font-size:16px;word-break:break-all">{escape(code)}</code></div>
{button}<p style="color:#516678;font-size:13px">Keep this code private. If you received this in error, contact your manager.</p>
</td></tr></table></td></tr></table></body></html>""",subtype="html")
