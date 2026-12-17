import httpx, re
from html import unescape
from urllib.parse import quote
from uuid import UUID
from fastapi import HTTPException
from .config import os, MODE, PROJECT, ADO_API_VERSION, fixture, selected_project
from .store import read


def azure(operation, iteration=None, ids=None, skip=0, project=None):
    """Read an Azure resource; this module intentionally has no write API."""
    current = selected_project(project)
    if not all(current) or not os.getenv("ADO_PAT"):
        raise HTTPException(
            503, "Configure the approved organization, project, team and read PAT."
        )
    org, project_name, team = map(lambda x: quote(x, safe=""), current)
    base = f"https://dev.azure.com/{org}/{project_name}/"
    path = team + "/_apis/work/teamsettings/iterations"
    body = None
    method = "GET"
    if operation == "items":
        try:
            path += "/" + str(UUID(iteration)) + "/workitems"
        except (ValueError, TypeError):
            raise HTTPException(422, "Invalid iteration ID.") from None
    elif operation == "members":
        path = f"_apis/projects/{project_name}/teams/{team}/members"
        base = f"https://dev.azure.com/{org}/"
    elif operation == "backlog":
        path = "_apis/wit/wiql"
        method = "POST"
        body = {"query": (
            "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project "
            "AND [System.WorkItemType] = 'User Story' AND [System.State] = 'New' "
            "AND [System.AssignedTo] = '' AND [System.Id] > " + str(int(skip)) +
            " ORDER BY [System.Id] ASC"
        )}
    elif operation == "batch":
        path = "_apis/wit/workitemsbatch"
        body = {"ids": ids, "$expand": "Relations", "errorPolicy": "Omit"}
        # Azure's batch read endpoint requires POST, but does not mutate work items.
        method = "POST"
    elif operation != "sprints":
        raise ValueError("Unsupported Azure operation")
    try:
        r = httpx.request(
            method,
            base + path,
            json=body,
            params={"api-version": ADO_API_VERSION, **({"$top": 100, "$skip": skip} if operation == "members" else {"$top": 1000} if operation == "backlog" else {})},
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


def sprints(project=None):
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
        for r in azure("sprints", project=project)["value"]
    ]


def clean(value):
    return unescape(re.sub("<[^>]*>", " ", str(value or ""))).strip()


def items(s, project=None):
    if MODE == "demo":
        return [
            x
            for x in fixture("stories") + list(read("manual").values())
            if x["sprint"] == s["id"]
        ]
    links = azure("items", s["id"], project=project)["workItemRelations"]
    ids = sorted({l["target"]["id"] for l in links if l.get("target")})
    return load_items(ids, s["path"], project)


def eligible_story(row):
    return (row["kind"].casefold() == "user story"
            and row["state"].casefold() == "new" and not row["owned"])


def backlog():
    ids = []
    while True:
        cursor = ids[-1] if ids else 0
        page = azure("backlog", skip=cursor)["workItems"]
        if not page:
            break
        batch = sorted({int(i["id"]) for i in page})
        if batch[0] <= cursor:
            raise HTTPException(503, "Azure backlog pagination failed.")
        ids.extend(batch)
        if len(page) < 1000:
            break
    return [r for r in load_items(ids) if eligible_story(r)]


def load_items(ids, iteration_path=None, project=None):
    output = []
    for i in range(0, len(ids), 200):
        batch = ids[i : i + 200]
        rows = azure("batch", ids=batch, project=project)["value"]
        if sorted(x["id"] for x in rows) != batch:
            raise HTTPException(
                503, "Incomplete Azure records. Refresh before planning."
            )
        for r in rows:
            f = r["fields"]
            required = ("System.TeamProject", "System.IterationPath", "System.Title", "System.WorkItemType", "System.State")
            if any(k not in f for k in required):
                raise HTTPException(503, "Azure returned incomplete work item fields.")
            if f["System.TeamProject"].casefold() != selected_project(project)[1].casefold():
                raise HTTPException(403, "Outside approved project.")
            if iteration_path is not None and f["System.IterationPath"] != iteration_path:
                continue
            ms = "Microsoft.VSTS.Common."
            tags = f.get("System.Tags", "").lower().split("; ")
            output.append(
                dict(
                    id=str(r["id"]), iterationPath=f["System.IterationPath"],
                    title=clean(f["System.Title"]),
                    kind=f["System.WorkItemType"],
                    state=f["System.State"],
                    description=clean(
                        f.get("System.Description")
                        or f.get("Microsoft.VSTS.TCM.ReproSteps")
                    ),
                    criteria=clean(f.get(ms + "AcceptanceCriteria")),
                    ownerName=(f["System.AssignedTo"].get("displayName") if isinstance(f.get("System.AssignedTo"),dict) else None),
                    childIds=[link.get("url","").rstrip("/").split("/")[-1] for link in r.get("relations",[]) if link.get("rel")=="System.LinkTypes.Hierarchy-Forward"],
                    owned=bool(f.get("System.AssignedTo")),
                    assignee=(f["System.AssignedTo"].get("id") if isinstance(f.get("System.AssignedTo"),dict) else None),
                    assignee_email=(f["System.AssignedTo"].get("uniqueName") if isinstance(f.get("System.AssignedTo"),dict) else None),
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
    lookup={r["id"]:r for r in output}
    for row in output:
        row["children"]=[{k:lookup[key][k] for k in ("id","title","state","kind","ownerName","remaining","assignee_email")} for key in row["childIds"] if key in lookup]
    return output
