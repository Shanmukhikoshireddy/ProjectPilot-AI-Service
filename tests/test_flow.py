import pytest, httpx
from concurrent.futures import ThreadPoolExecutor
from fastapi.testclient import TestClient
from service.app import main, store, providers, search

client = TestClient(main.app, base_url="http://localhost")
post = lambda path, **kw: client.post("/" + path, json=kw)


def result(item=248, h=6):
    return post(f"analysis/24/{item}", effort=h).raise_for_status().json()


@pytest.fixture(scope="module", autouse=True)
def setup(request):
    assert main.MODE == "demo"
    assert (
        not store.read("plans")
        and not store.read("offers")
        and not store.read("manual")
        and not store.read("release")
    ), "Use clean demo database"
    request.config._pp_seeded = True
    store.seed()
    search.build()
    store.seed()
    search.build()
    # A fresh Atlas index is asynchronous. Wait for the seeded vectors.
    import time
    until = time.monotonic() + 120
    while True:
        try:
            if search.retrieve("Reporting"):
                break
        except ValueError:
            pass
        if time.monotonic() >= until:
            pytest.fail("Demo vector index did not become ready within 120 seconds.")
        time.sleep(2)
    yield
    store.reset()


def test_real_retrieval():
    r = result()
    assert len({d["id"] for d in r["picks"]}) == 3
    p = r["picks"][0]
    assert p["balance"] == 2 and "Reconciled" in p["evidence"]["text"]
    assert any(d["balance"] == 0 for d in r["picks"])
    assert any(d["growth"] for d in r["picks"])
    assert any(d["net"] == None for d in r["others"])
    assert any("Confirm mentoring" in d["reasons"] for d in r["others"])
    assert result(250)["picks"][0]["id"] != p["id"]
    assert not result(h=None)["picks"]


def test_plan():
    day = ["2026-12-08"]
    post("plan/24/dev-priya", work=29, leave=day, holidays=day).raise_for_status()
    r = result()
    assert len(r["picks"]) == 2
    assert next(d for d in r["others"] if d["id"] == "dev-priya")["balance"] == -3
    store.reset()


def test_offer(monkeypatch):
    monkeypatch.setattr(main, "session_user", lambda cookie: {"role": "manager"})
    def submit(i):
        return (
            post("offer/24/248", recipient="dev-priya", effort=6, deadline="2026-12-11")
            .raise_for_status()
            .json()
        )

    with ThreadPoolExecutor(2) as pool:
        assert len(set(pool.map(submit, range(2)))) == 1
    assert len(client.get("/workspace").json()["offers"]) == 1
    assert result()["picks"][0]["net"] == 8
    for k in (251, 254):
        assert post("offer/24/" + str(k)).status_code == 409
    assert not store.read("offers", "azure")


@pytest.mark.parametrize(
    "args",
    [
        {"effort": 0},
        {"effort": -1},
        {"effort": 1001},
        {"deadline": "xyz"},
        {"deadline": "2027-01-01"},
    ],
)
def test_validation(args):
    assert post("analysis/24/248", **args).status_code == 422


def test_manual():
    args = dict(
        description="Classify fossils from the Jurassic era", kind="Story", criteria=""
    )
    for t in ("   ", "a" * 201):
        assert post("manual/24", title=t, **args).status_code == 422
    k = post("manual/24", title="Paleontology", **args).json()
    assert not result(k)["picks"]
    assert len(client.get("/weeks/dev-priya").json()) == 8
    post("release/24", deadline="2026-12-11").raise_for_status()


def test_search_failure(monkeypatch):
    monkeypatch.setattr(search, "retrieve", lambda _: 1 / 0)
    assert post("analysis/24/248").status_code == 503


@pytest.mark.parametrize("code", [401, 403, 429, 200])
def test_azure(monkeypatch, code):
    monkeypatch.setenv("ADO_PAT", "dummy")
    monkeypatch.setattr(providers, "MODE", "azure")
    monkeypatch.setattr(providers, "selected_project", lambda project=None: ("org", "p", "team"))
    calls = []

    def mock(method, url, **kwargs):
        calls.append(method)
        row = {
            "id": 1,
            "rev": 2,
            "fields": {
                "System.TeamProject": "p",
                "System.IterationPath": "p",
                "System.WorkItemType": "Bug",
                "System.Title": "<b>Bug</b>",
                "System.State": "New",
            },
        }
        return httpx.Response(
            code,
            json={"workItemRelations": [{"target": {"id": 1}}] * 2, "value": [row]},
        )

    monkeypatch.setattr(httpx, "request", mock)
    with pytest.raises(ValueError):
        providers.azure("assign")
    s = dict(id="0" * 32, path="p")
    if code == 200:
        assert providers.items(s)[0]["title"] == "Bug"
        assert calls == ["GET", "POST"]
    else:
        with pytest.raises(main.HTTPException) as exc:
            providers.items(s)
        assert "dummy" not in str(exc)


def test_later_work():
    post(
        "plan/24/dev-priya", work=8, scheduled="2026-12-11", leave=[], holidays=[]
    ).raise_for_status()
    r = post("analysis/24/248", effort=6, deadline="2026-12-07").json()
    assert r["picks"][0]["balance"] == 2
