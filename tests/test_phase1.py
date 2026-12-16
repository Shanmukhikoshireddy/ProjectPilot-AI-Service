import unittest
from service.app import matching as m

class Encoder:
    def __init__(self): self.calls = 0
    def encode_many(self,texts):
        self.calls += 1
        return [[1.,0.] for _ in texts]

class Checks(unittest.TestCase):
    def setUp(self):
        m._cache.clear()
        self.enc=Encoder()
        self.story=dict(id="1736",kind="User Story",title="Import thermal + visual images",
                        description="Select asset and preserve original files",criteria="Unit test code coverage API",owned=True)
        self.people=[dict(id=str(i),skills=[],net=None) for i in range(5)]
        self.rows=[dict(developer=str(i),text=t,source="test",date="") for i,t in enumerate([
            "Frontend bulk upload and manual image pairing", "YOLO thermal segmentation",
            "Backend asset validation", "QA tested upload", "Discussed thermal project"])]
    def check(self,effort=None,ns="A"):
        return m.rank(self.story,self.people,self.rows,self.enc,ns,effort,set("01234"))
    def test_workstreams(self):
        r=self.check()
        self.assertFalse(r["picks"])
        self.assertEqual({k:[d['id'] for d in v] for k,v in r["groups"].items()},
                         {"Frontend":["0"],"Backend":["2"],"QA":["3"]})
        self.assertIn("Confirm effort",r["groups"]["Frontend"][0]["reasons"])
    def test_capacity(self):
        self.people[0].update(net=10,skills=["Asset mapping","File integrity"])
        self.assertEqual(self.check(8)["picks"][0]["balance"],2)
        self.assertFalse(self.check(12)["picks"])
    def test_revoke_and_cache(self):
        self.check()
        self.check()
        self.assertEqual(self.enc.calls,1)
        self.check(ns="B")
        self.assertEqual(self.enc.calls,2)
        self.rows.pop(0)
        self.assertFalse(self.check()["groups"]["Frontend"])
    def test_tasks(self):
        items=[dict(id="52",assignee="2",title="Backend asset API",state="Closed",kind="Task",changed="2026-12-01")]
        members=[dict(azure_id="2",verified=True)]
        self.assertEqual(len(m.completed(items,members,"1736")),1)
        self.assertFalse(m.completed(items,members,"52"))
        members[0]["verified"]=False
        self.assertFalse(m.completed(items,members,"1736"))
    def test_profile(self):
        self.people[4]["skills"]=["React","File import"]
        self.assertIn("4",[d["id"] for d in self.check()["groups"]["Frontend"]])
    def test_task_type(self):
        self.story.update(kind="Task",title="BE | asset picker",description="")
        self.assertIn("Backend",m.scope(self.story)[2])
    def test_azure_flow(self):
        from unittest.mock import patch
        from types import SimpleNamespace
        import os
        with patch.dict(os.environ, MONGODB_URI="mongodb://localhost",DATA_MODE="demo"):
            from service.app import planning, company, main
        from fastapi import HTTPException
        members=[dict(azure_id="0",verified=True)]
        s=dict(id="24",start="2026-12-01",end="2026-12-11")
        with patch.object(planning,"MODE","azure"), patch.object(company,"team",return_value=members), patch.object(company,"histories",return_value=self.rows[:1]), patch.object(planning,"roster",return_value=self.people[:1]), patch.object(planning.search,"encoder",self.enc):
            result=planning.analyze(s,self.story,SimpleNamespace(deadline=None,effort=None))
            self.assertEqual(result["groups"]["Frontend"][0]["id"],"0")
        with patch.object(main,"MODE","azure"),self.assertRaises(HTTPException) as error:
            main.offer("24","1736",main.Request())
        self.assertEqual(error.exception.status_code,403)
