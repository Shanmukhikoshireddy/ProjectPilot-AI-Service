# ProjectPilot AI · InventX local workspace

Single-user demo. No extension, external LLM, paid model or Azure write operation. Use only on a trusted private computer. No shared-server deployment or authentication is included. The separate HTML preview uses precomputed sample matches and browser storage. Use this project for new stories and actual search.

## Windows setup

Install Python 3.12 x64, Node 24.22.x and Docker Desktop with Linux containers. Open PowerShell in the extracted folder containing compose.yaml. Internet is needed for initial dependency, model and container downloads. Estimate 3–5 GB free RAM plus the OS, and 10 GB disk. On 8 GB, build the UI before starting containers and close unused programs.

```powershell
Copy-Item .env.example .env
notepad .env
```

Set POSTGRES_PASSWORD to a new random alphanumeric local password. Leave the DATABASE_URL placeholder intact for interpolation. Keep DATA_MODE=demo. Do not commit .env.

```powershell
py -3.12 -m venv .venv
$p = ".\.venv\Scripts\python.exe"
& $p -m pip install -r windows.lock
npm.cmd --prefix gui ci
npm.cmd --prefix gui run build
docker compose up -d
& $p -m service.app.cli download
docker compose exec database pg_isready -U pilot
Invoke-RestMethod http://127.0.0.1:9200
```

Wait for both services to respond. Check docker compose logs if startup fails. For demo mode only, a compatible hosted Elasticsearch 8 instance with script scoring enabled can replace the local search container. Set ELASTICSEARCH_URL to its HTTPS URL and ES_API_KEY to an authorized key, and start only database. Story queries and vectors then go to that service. Use synthetic content only.

```powershell
& $p -m alembic upgrade head
& $p -m service.app.cli seed
& $p -m uvicorn service.app.main:app --host 127.0.0.1 --no-proxy-headers --no-access-log
```

In a second terminal in the same folder run npm.cmd --prefix gui start. Open http://127.0.0.1:3000. Stop both terminals with Ctrl+C and use docker compose stop. Restart with docker compose start and the two server commands. Keep all ports local. Elasticsearch has authentication disabled on loopback.

## Five-minute walkthrough

1. Inspect Sprint 24. The demo clock is December 7, 2026. Optionally set December 11 as the release date. Open the critical reporting defect #248.
2. Analyze with six hours and December 11 deadline. Expand Priya's evidence FIN-104. Eight hours available leaves two projected. Inspect Rhea, Mira and the conditional list.
3. Open Team workload, search Priya, change commitments from 32 to 37 and save. Reopen #248 and analyze. Recognizable evidence remains, with a three-hour shortfall. Restore 32.
4. Analyze again and record an offer to Priya. Refresh Offers and select her simulated inbox. Confirm capacity remains eight hours. No real person receives a message.
5. Ask Pilot about risks and pending offers. Compare #250 for mobile work. Try a manual item via New item.

## Architecture and data policy

gui/app renders the workspace, gui/src holds components and typed API access. service/app separates HTTP validation, providers, planning, search, embedding and storage. Migration 001 creates separate PostgreSQL tables of JSON documents keyed by scope and record key. Offers use the story key for conflict-safe inserts. A repeated identical eligible request returns the existing reference. Each row stores actor, UTC time and candidate evidence. Inbox is a manager preview, never an employee login.

Twenty fictional profiles, eight weekly timesheets each and dated evidence use stable IDs. The week key combines developer and Monday. Only selected meaningful entries feed search. History is illustrative, never deducted from capacity. Idempotent seed upserts IDs and rebuilds vectors. Changed evidence or encoder changes the index fingerprint. For a different model update config, pooling, mapping dimension and tests together, download, then seed. Old indexes remain until explicitly retired. Seed does not delete removed IDs.

MiniLM ONNX embeds locally. Exact Elasticsearch cosine similarity plus a bounded keyword bonus up to 0.04 filters at 0.34. Best evidence per person, then skill coverage up to 0.06, matching goal 0.02, remaining buffer up to 0.01. Thresholds are demo heuristics, not validated probabilities. Mentoring is required for a matched goal absent from demonstrated skills. Other gaps are shown for human review. Skill labels and investigation prompts use a limited rule dictionary. Guided Q&A routes keywords to the selected item or sprint, not general conversation. No trained risk predictor.

Capacity uses remaining weekdays inclusive of today, eight hours per day. Leave and holidays are full days counted once. Each person has one synthetic commitment block per sprint, initially scaled from a five-day fixture. Deduct the entire block unless it starts after the deadline. No task-by-task scheduling or Azure parent/child hours are imported. This conservative approximation can understate time for early deadlines. Edited live plans expire to unknown the next day. Pending offers reserve zero hours. An optional release date within the sprint sets a default deadline. Risk flags use open severity 1, explicit blocked tag, unowned priority 1 and priority 1 age. Staffing constraints appear separately.

## Optional Azure read mode

Obtain approval for local processing and storage of project references. Stop the API, edit .env locally, set DATA_MODE=azure and fill organization, project name, team name and short-lived Work Items (Read) PAT. Use names, not URLs. Keep both database and search local. Restart the API and reload the browser. Replace an expired PAT the same way. Explicit smoke test:

```powershell
.\.venv\Scripts\python.exe -m service.app.cli azure-smoke
```

Only team iteration reads and project batch reads are implemented. Exact iteration path required. Partial results fail closed. Set OPEN_STATES, CLOSED_STATES and OFFER_TYPES as comma-separated names without extra spaces, and AGING_DAYS as an integer. Verify workflow and assignee visibility with the project owner before use. Standard Azure fields only. The provider assumes an absent AssignedTo means unassigned in a complete record. Rechecks revision and ownership at offer time. Missing sprint dates prevent feasible offers. No Azure employee mapping, remote AI, acceptance, notifications or assignments. Live offer notes and references persist locally. Do not include confidential notes. Local mode trusts the computer operator. Never proxy or expose these services.

## Tests

Use a clean disposable demo database. Reset deletes all demo offers, manual stories, dates and plan edits, leaving live scopes intact. Browser tests create demo records. Start both servers for the browser test.

```powershell
$p = ".\.venv\Scripts\python.exe"
& $p -m service.app.cli reset-demo
& $p -m pytest --cov=service.app -q
npm.cmd --prefix gui test
npm.cmd --prefix gui run typecheck
& $p -m playwright install chromium
& $p tests/browser.py
```

## Verification report

Linux, Python 3.12, Node 24, native PostgreSQL 19.0 and Elasticsearch 8.17.3. Commands ran against real infrastructure.

- python -m alembic upgrade head, model download, seed and indexing passed.
- python -m pytest --cov=service.app -q — 15 passed, 0 failed, 2 warnings. Imported backend modules 93% statement coverage (CLI excluded), planning 99%. Includes repeat indexing, real semantic retrieval, concurrent PostgreSQL offers and mocked Azure.
- npm test — 2 passed, 0 failed. npm run typecheck and npm run build passed.
- CHROME=/tmp/chromium python tests/browser.py — offer and manual story/error recovery flows passed. Includes reload, inbox and 390px overview overflow check. Offline HTML offer flow passed separately. The standard browser download failed here, so Playwright used another Chromium executable.

Windows installation, Docker Compose with PostgreSQL 17, real Azure access, organizational security review, all mobile screens and 8 GB performance remain unverified. This is a local demonstration, not a production staffing system.
