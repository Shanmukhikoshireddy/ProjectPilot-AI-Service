import httpx, re
from html import unescape
from urllib.parse import quote
from uuid import UUID
from fastapi import HTTPException
from .config import os, MODE, PROJECT, fixture
from .store import read


def azure(operation, iteration=None, ids=None):
    if not all(PROJECT) or not os.getenv("ADO_PAT"):
        raise HTTPException(
            503, "Configure the approved organization, project, team and read PAT."
        )
    org, project, team = map(lambda x: quote(x, safe=""), PROJECT)
    base = f"https://dev.azure.com/{org}/{project}/"
    path = team + "/_apis/work/teamsettings/iterations"
    body = None
    if operation == "items":
        try:
            path += "/" + str(UUID(iteration)) + "/workitems"
        except (ValueError, TypeError):
            raise HTTPException(422, "Invalid iteration ID.") from None
    elif operation == "batch":
        path = "_apis/wit/workitemsbatch"
        body = {"ids": ids, "$expand": "Relations", "errorPolicy": "Omit"}
    elif operation != "sprints":
        raise ValueError("Unsupported Azure operation")
    try:
        r = httpx.request(
            "POST" if body else "GET",
            base + path,
            json=body,
            params={"api-version": "7.1"},
            auth=("", os.environ["ADO_PAT"]),
            timeout=18,
            follow_redirects=False,
        )
        if not r.is_success:
            raise HTTPException(
                503,
                {
                    401: "Replace expired or invalid PAT.",
                    403: "Project access denied.",
                    429: "Azure rate limit. Retry later.",
                }.get(r.status_code, "Azure read failed. Check configuration and PAT."),
            )
        return r.json()
    except (ValueError, httpx.HTTPError):
        raise HTTPException(
            503, "Azure unavailable. Check connection and PAT."
        ) from None


def sprints():
    if MODE == "demo":
        return fixture("sprints")
    return [
        dict(
            id=r["id"],
            name=r["name"],
            path=r["path"],
            start=(r["attributes"].get("startDate") or "")[:10],
            end=(r["attributes"].get("finishDate") or "")[:10],
        )
        for r in azure("sprints")["value"]
    ]


def clean(value):
    return unescape(re.sub("<[^>]*>", " ", str(value or ""))).strip()


def items(s):
    if MODE == "demo":
        return [
            x
            for x in fixture("stories") + list(read("manual").values())
            if x["sprint"] == s["id"]
        ]
    links = azure("items", s["id"])["workItemRelations"]
    ids = sorted({l["target"]["id"] for l in links if l.get("target")})
    output = []
    for i in range(0, len(ids), 200):
        batch = ids[i : i + 200]
        rows = azure("batch", ids=batch)["value"]
        if sorted(x["id"] for x in rows) != batch:
            raise HTTPException(
                503, "Incomplete Azure records. Refresh before planning."
            )
        for r in rows:
            f = r["fields"]
            required = ("System.TeamProject", "System.IterationPath", "System.Title", "System.WorkItemType", "System.State")
            if any(k not in f for k in required):
                raise HTTPException(503, "Azure returned incomplete work item fields.")
            if f["System.TeamProject"].casefold() != PROJECT[1].casefold():
                raise HTTPException(403, "Outside approved project.")
            if f["System.IterationPath"] != s["path"]:
                continue
            ms = "Microsoft.VSTS.Common."
            tags = f.get("System.Tags", "").lower().split("; ")
            output.append(
                dict(
                    id=str(r["id"]),
                    title=clean(f["System.Title"]),
                    kind=f["System.WorkItemType"],
                    state=f["System.State"],
                    description=clean(
                        f.get("System.Description")
                        or f.get("Microsoft.VSTS.TCM.ReproSteps")
                    ),
                    criteria=clean(f.get(ms + "AcceptanceCriteria")),
                    owned=bool(f.get("System.AssignedTo")),
                    critical=str(f.get(ms + "Severity", "")).startswith("1"),
                    urgent=f.get(ms + "Priority") == 1,
                    blocked="blocked" in tags,
                    created=f.get("System.CreatedDate", "")[:10],
                    changed=f.get("System.ChangedDate", "")[:10],
                    remaining=f.get("Microsoft.VSTS.Scheduling.RemainingWork"),
                    links=[x["rel"] for x in r.get("relations", [])],
                    effort=None,
                    revision=r["rev"],
                )
            )
    return output
