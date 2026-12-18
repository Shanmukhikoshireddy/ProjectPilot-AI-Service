import json
import unittest
from unittest.mock import patch
from service.app import recommendation_reasons as rr

class Reasons(unittest.TestCase):
    def setUp(self):
        self.row = dict(name="Private Person", net=24, balance=16, reasons=[], matched=["Synchronization"],
                        examples=[dict(text="PrivateCo confidential IndexedDB")])
        self.story = {"title":"Offline use for client SECRET"}
        self.result = {"groups":{"Implementation":[self.row]}}
        self.answer = dict(ref=1,need="offline use",signal="local storage",
                           link="Local storage supports offline use by keeping changes on the device.")
    def test_private(self):
        with patch.dict(rr.os.environ,COHERE_REASONS_ENABLED="true",COHERE_API_KEY="fake"),patch.object(rr.httpx,"post") as post:
            post.return_value.json.return_value={"message":{"content":[{"text":json.dumps({"r0":self.answer})}]}}
            rr.explain(self.result,self.story)
            payload=str(post.call_args.kwargs["json"])
            for secret in ["Private","SECRET","confidential","IndexedDB"]:
                self.assertNotIn(secret,payload)
            self.assertEqual(self.row["explanation"]["ref"],1)
            self.assertEqual(self.row["balance"],16)
    def test_invalid(self):
        for bad in [dict(self.answer,ref=2),dict(self.answer,link="Hire this person for offline use"),None]:
            with patch.object(rr,"generate",return_value={"r0":bad}):
                rr.explain(self.result,self.story)
                self.assertNotIn("explanation",self.row)
    def test_disabled(self):
        with patch.dict(rr.os.environ,COHERE_REASONS_ENABLED="false"),patch.object(rr.httpx,"post") as post:
            rr.explain(self.result,{"title":"Local storage"})
            post.assert_not_called()
            self.assertEqual(self.row["sharedEvidence"]["term"],"local storage")
    def test_timeout(self):
        with patch.dict(rr.os.environ,COHERE_REASONS_ENABLED="true",COHERE_API_KEY="fake"),patch.object(rr.httpx,"post",side_effect=rr.httpx.ReadTimeout("timeout")):
            rr.explain(self.result,self.story)
            self.assertNotIn("explanation",self.row)
            self.assertEqual(self.row["reasons"],[])
    def test_no_history(self):
        self.row["examples"]=[]
        with patch.object(rr.httpx,"post") as post:
            rr.explain(self.result,self.story)
            post.assert_not_called()
