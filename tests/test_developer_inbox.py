from unittest.mock import MagicMock
from datetime import date, timedelta
import mongomock
import pytest
from fastapi.testclient import TestClient
from service.app import main, store, offer_mail, local_offers, auth, company


@pytest.fixture
def demo(monkeypatch):
    db = mongomock.MongoClient().isolated
    for module in (store, local_offers, offer_mail):
        monkeypatch.setattr(module, "db", db)
    monkeypatch.setattr(main, "MODE", "azure")
    monkeypatch.setattr(main, "sprints", lambda: [{"id":"s"}])
    person = dict(id="dev1", name="Alex", email="alex@example.org", reasons=[], net=16,
                  matched=[], basis="Project role")
    monkeypatch.setattr(main,"check_fit",lambda *a: (dict(id="205",title="Offline access",description="Inspect <offline> safely",criteria="1. Save 2. Sync"),person))
    monkeypatch.setattr(company,"team",lambda: [dict(verified=True,azure_id="dev1",employee=person)])
    smtp = MagicMock()
    monkeypatch.setattr(offer_mail.smtplib, "SMTP", smtp)
    for name,value in dict(EMAIL_ENABLED="true",SMTP_USERNAME="test@example.org",SMTP_PASSWORD="fake",SMTP_HOST="example.org").items():
        monkeypatch.setenv(name,value)
    def client(name,role):
        c = TestClient(main.app, base_url="http://localhost")
        user = dict(email=name+"@example.org", role=role, name=name)
        store.save("users", user["email"], user)
        c.cookies.set("pp_session",auth.create_session(user))
        return c
    return client("boss","manager"),client("alex","developer"),client("other","developer"),smtp


def offer(c):
    r = c.post("/local-offer/s/205",json=dict(stream="Implementation",recipient="dev1",effort=8,deadline=str(date.today()+timedelta(days=5))))
    assert r.status_code == 200,r.text
    return r.json()


def test_mail_and_inbox(demo):
    manager,dev,other,smtp = demo
    result=offer(manager)
    assert "code" not in result
    server=smtp.return_value.__enter__.return_value
    message=server.send_message.call_args.args[0]
    assert str(message["To"])=="alex@example.org"
    html = message.get_body(preferencelist=("html",)).get_content()
    assert "Inspect &lt;offline&gt; safely" in html and "Implementation" in html and "8 h" in html
    assert server.starttls.called
    code=message.get_body(preferencelist=("plain",)).get_content().split("offer: ")[1].splitlines()[0]
    ref=result["ref"]
    path="/developer/offers/s/"+ref+"/open"
    reply="/local-response/s/"+ref
    assert other.get("/developer/offers").json()==[]
    assert other.post(path,json={"code":code}).status_code==404
    assert dev.post(reply,json={"action":"Cancel"}).status_code==403
    assert manager.post(reply,json={"action":"Accept"}).status_code==403
    assert dev.post(reply,json={"action":"Accept"}).status_code==403
    assert dev.post(path,json={"code":"wrong"}).status_code==403
    assert dev.post(path,json={"code":code}).status_code==200
    assert dev.get("/developer/offers").json()[0]["title"]=="Offline access"
    assert dev.get("/developer/offers").json()[0]["details"]["criteria"]=="1. Save 2. Sync"
    assert dev.post(reply,json={"action":"Ask","message":"When?"}).status_code==200
    assert manager.post(reply,json={"action":"Reply","message":"Today"}).status_code==200
    assert dev.post(reply,json={"action":"Accept"}).json()["status"]=="Accepted"


def test_resend_and_failure(demo):
    manager,dev,other,smtp=demo
    smtp.side_effect=OSError()
    result=offer(manager)
    assert result["delivery"]=="Email delivery unconfirmed"
    ref=result["ref"]
    path="/developer/offers/s/"+ref+"/open"
    assert "title" not in dev.get("/developer/offers").json()[0]
    assert dev.post("/offer-email/s/"+ref,json={}).status_code==403
    doc=local_offers.ledger("s")
    doc["rows"][0].pop("recipientEmail")
    local_offers.commit(doc)
    new=manager.post("/offer-email/s/"+ref,json={}).json()
    assert dev.post(path,json={"code":result["code"]}).status_code==403
    assert dev.post(path,json={"code":new["code"]}).status_code==200
    assert len(dev.get("/developer/offers").json())==1
    assert dev.post("/local-response/s/"+ref,json={"action":"Decline","message":"No capacity"}).json()["status"]=="Declined"

def test_old_offer_details(demo,monkeypatch):
    from service.app import providers
    manager,dev,_,smtp=demo
    smtp.side_effect=OSError()
    result=offer(manager)
    doc=local_offers.ledger("s")
    doc["rows"][0].pop("details")
    local_offers.commit(doc)
    monkeypatch.setattr(providers,"load_items",lambda ids:[dict(description="Legacy",criteria="Sync",revision=2)])
    monkeypatch.setattr(providers,"sprints",lambda:[dict(id="s",name="Sprint 5")])
    assert "details" not in dev.get("/developer/offers").json()[0]
    assert dev.post("/developer/offers/s/"+result["ref"]+"/open",json={"code":result["code"]}).status_code==200
    row=dev.get("/developer/offers").json()[0]
    assert row["changed"] and row["details"]["sprint"]=="Sprint 5"
