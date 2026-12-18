import mongomock
from pymongo.read_preferences import ReadPreference
import pytest
from service.app import company, planning, search
from service.app.store import db, setup_indexes, save
from bson import ObjectId
from types import SimpleNamespace

A='00000000-0000-0000-0000-000000000001'
B='00000000-0000-0000-0000-000000000002'

@pytest.fixture(autouse=True)
def company_sandbox(monkeypatch):
    from service.app import config, store, local_offers, team_roles
    isolated = mongomock.MongoClient().projectpilot
    for module in (store, local_offers):
        monkeypatch.setattr(module, "db", isolated)
    for module in (planning, store, team_roles, config):
        monkeypatch.setattr(module, "MODE", "azure")
    token = config.ACTIVE_PROJECT.set(("o", "p", "t"))
    try:
        yield
    finally:
        config.ACTIVE_PROJECT.reset(token)

def member(uid,name,email): return {'identity':{'id':uid,'displayName':name,'uniqueName':email}}

def test_suggestions_are_never_automatic():
    employees=[{'_id':'1','firstName':'Priya','lastName':'Nair','email':'priya@example.com'}]
    result=company.matches([member(A,'  PRIYA  Nair  ','priya@example.com')],employees,{})
    assert result[0]['suggestions']==['1'] and not result[0]['verified']
    assert company.matches([member(A,'Priya Nair','PRIYA@example.com')],employees,{A:{'employee_id':'1','eligible':True}})[0]['verified']

def test_ambiguous_and_duplicate_identity():
    employees=[{'_id':'1','email':'priya@example.com'},{'_id':'2','email':'PRIYA@example.com'}]
    assert company.matches([member(A,'Priya Nair','priya@example.com')],employees,{})[0]['ambiguous']
    mappings={A:{'employee_id':'1','eligible':True}, B:{'employee_id':'1','eligible':True}}
    assert all(not m['verified'] for m in company.matches([member(A,'Priya Nair','priya@example.com'),member(B,'Other Person','other@example.com')],employees,mappings))

def test_readonly_timesheet_extraction(monkeypatch):
    monkeypatch.setenv('COMPANY_TIMESHEETS_COLLECTION', 'timesheets')
    database=mongomock.MongoClient().company
    monkeypatch.setattr(company,'company_db',lambda:database)
    text='Reconciled dashboard and export totals'
    t={'status':'APPROVED','workDescription':text,'subTasks':[]}
    database.timesheets.insert_one({'employeeId':'1','divisionSubmissions':{'2026-12-01':[{'tasks':[t]}],'2026-12-02':[{'tasks':[t,{'status':'DRAFT','workDescription':'ignore'}]}]}})
    records=company.histories({'verified':True,'employee_id':'1','azure_id':A})
    assert len(records)==1 and records[0]['text']==text
    assert company.histories({'verified':False})==[]

def test_company_source_is_configured_for_reads_only(monkeypatch):
    company.company_db.cache_clear()
    monkeypatch.setenv('COMPANY_MONGODB_URI', 'mongodb://readonly:secret@localhost/company')
    monkeypatch.setenv('COMPANY_MONGODB_DATABASE', 'company')
    database = company.company_db()
    assert database.client.options.read_preference == ReadPreference.SECONDARY_PREFERRED
    company.company_db.cache_clear()

@pytest.mark.parametrize("effort", [None, 6])
def test_live_roster_and_conditional_recommendations(monkeypatch, effort):
    if effort is not None:
        # Simulate unavailable capacity independently of automatic task estimates.
        from service.app import team_roles
        def unknown_capacity(people, rows):
            for person in people:
                person["net"] = None
            return people
        monkeypatch.setattr(team_roles, "workload", unknown_capacity)
    monkeypatch.setenv('COMPANY_EMPLOYEES_COLLECTION', 'employees')
    monkeypatch.setenv('COMPANY_TIMESHEETS_COLLECTION', 'timesheets')
    monkeypatch.delenv('COMPANY_MANAGER_EMAIL', raising=False)
    monkeypatch.setenv('COMPANY_MANAGER_NAME', 'Pawan Pulivarthi')
    setup_indexes()
    database=mongomock.MongoClient().company
    monkeypatch.setattr(company,'company_db',lambda:database)
    database.employees.insert_one({'_id':'1','firstName':'Priya','lastName':'Nair','email':'priya@example.com','reportingManagerName':'Pawan Pulivarthi','skills':['Reporting']})
    database.employees.insert_one({'_id':'2','firstName':'Mira','lastName':'Rao','email':'mira@example.com','reportingManagerName':'Pawan Pulivarthi'})
    database.timesheets.insert_one({'employeeId':'1','divisionSubmissions':{'2026-12-01':[{'tasks':[{'status':'APPROVED','workDescription':'Reconciled reporting discrepancies'}]}]}})
    monkeypatch.setattr(company,'team_members',lambda:[member(A,'Priya Nair','priya@example.com'),member(B,'Mira Rao','mira@example.com')])
    save('identity_mappings',A,{'employee_id':'1','eligible':True})
    save('identity_mappings',B,{'employee_id':'2','eligible':True})
    monkeypatch.setattr(search.encoder,'encode_many',lambda texts:[[1.0,0.0] for _ in texts])
    sprint={'id':'s','start':'2026-12-01','end':'2026-12-31'}
    save("team_config", "active", {"settings": {}, "revision": 1,
        "profiles": {key: {"role": "Developer", "tracks": ["Python"], "enabled": True} for key in ("1", "2")}})
    story={'id':'101','owned':False,'title' :'Reporting totals','description':'Reconcile totals','criteria':'','kind':'Bug'}
    result=planning.analyze(sprint,story,SimpleNamespace(deadline=None,effort=effort))
    assert not result['picks']
    byname={d['name']:d for d in result['others']}
    assert ('Confirm effort' if effort is None else 'Confirm availability') in byname['Priya Nair']['reasons']
    assert 'Reporting' in byname['Priya Nair']['matched']
    assert byname['Mira Rao']['basis'] == 'Project role'
    assert not byname['Mira Rao']['examples']

def test_unverified_members_remain_visible_without_company_fields(monkeypatch):
    monkeypatch.setattr(company, 'team', lambda: [
        {'azure_id': A, 'name': 'Priya Nair', 'verified': False, 'employee': None},
    ])
    roster = company.real_roster()
    assert roster == [{
        'id': A,
        'name': 'Priya Nair',
        'team': 't',
        'role': 'Needs identity confirmation',
        'skills': [],
        'learning_goals': [],
        'support': None,
        'hours': None,
        'profile': {'role':'Unconfirmed','tracks':[], 'enabled':False},
    }]
