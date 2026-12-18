import os, unittest
from unittest.mock import patch
from copy import deepcopy
from datetime import timedelta

with patch.dict(os.environ, DATA_MODE="demo", MONGODB_URI="mongodb://localhost"):
    from service.app import matching, local_offers as flow, main
from fastapi import HTTPException


class Planning(unittest.TestCase):
    def setUp(self):
        self.people = [
            dict(
                id=str(i),
                name=str(i),
                skills=[],
                net=16,
                gross=20,
                profile=dict(role="QA", enabled=True, tracks=[]),
            )
            for i in range(5)
        ]

    def check(self):
        return matching.rank(
            dict(id="s", kind="User Story", title="Accept a ticket", owned=False),
            self.people,
            [],
            None,
            None,
            8,
            set("01234"),
        )

    def test_inclusion(self):
        self.people[-1]["profile"]["enabled"] = False
        result = self.check()
        self.assertEqual(len(result["groups"]["QA"]), 3)
        self.assertEqual(len(result["alternatives"]["QA"]), 1)
        self.assertEqual(len(result["others"] + result["picks"]), 4)
        self.assertFalse(result["groups"]["Backend"])
        self.assertNotIn("'score':", str(result))
        self.assertEqual(result["groups"]["QA"][0]["basis"], "Project role")

    def test_soft_target(self):
        first = self.check()["groups"]["QA"][0]
        self.people[int(first["id"])]["storyCount"] = 3
        self.assertNotEqual(first["id"], self.check()["groups"]["QA"][0]["id"])

    def test_capacity(self):
        for p, n in zip(self.people, [None, 0, 3, 10, 16]):
            p["net"] = n
        self.assertEqual([r["net"] for r in self.check()["groups"]["QA"][:2]], [16, 10])


class Offers(unittest.TestCase):
    def setUp(self):
        self.doc = dict(_id="demo", version=0, rows=[])
        self.x = dict(id="1", title="ticket", revision=4, offerable=True)
        self.q = main.Invitation(
            recipient="u",
            stream="QA",
            effort=8,
            revision=4,
            deadline=flow.today() + timedelta(days=1),
        )
        self.person = dict(
            id="u", name="Test", net=8, basis="Project role", matched=[], reasons=[]
        )
        db = patch.object(flow, "db").start()
        self.addCleanup(patch.stopall)
        db.local_offers.find_one.side_effect = lambda f: deepcopy(self.doc)
        self.db = db
        self.data = flow.create(self.doc, self.x, self.q, self.person)
        self.o = self.doc["rows"][0]

    def act(self, action, message=""):
        flow.respond(
            self.doc,
            self.o,
            flow.Action(action=action, message=message, code=self.data["code"]),
            lambda o: None,
        )

    def net(self):
        return flow.apply_load([self.person.copy()], self.doc["rows"])[0]["net"]

    def test_cycle(self):
        self.assertEqual(self.net(), 0)
        self.act("Ask", "Which platform?")
        with self.assertRaises(HTTPException):
            self.act("Accept")
        self.act("Reply", "Web")
        self.act("Accept")
        self.assertEqual(self.net(), 0)
        with self.assertRaises(HTTPException):
            self.act("Accept")
        self.act("Complete")
        self.assertEqual(self.net(), 8)

    def test_decline(self):
        with self.assertRaises(HTTPException):
            self.act("Decline")
        self.act("Decline", "Leave")
        self.assertEqual(self.net(), 8)

    def test_code(self):
        self.act("Accept")
        self.assertNotIn("digest", flow.public([self.o])[0])

    def test_expire(self):
        self.o["expires"] = "2000"
        self.assertEqual(flow.ledger("s")["rows"][0]["status"], "Expired")

    def test_duplicate(self):
        with self.assertRaises(HTTPException):
            flow.create(self.doc, self.x, self.q, self.person)

    def test_race(self):
        result = self.db.local_offers.replace_one.return_value
        result.matched_count = 0
        result.upserted_id = None
        with self.assertRaises(HTTPException):
            self.act("Cancel")

    def test_recheck(self):
        with patch.object(main, "MODE", "azure"), patch.object(
            main,
            "check_fit",
            return_value=(self.x, dict(net=-1, reasons=["9h shortfall"])),
        ), self.assertRaises(HTTPException):
            main.reply(
                "s", self.o["ref"], flow.Action(action="Accept", code=self.data["code"])
            )

    def test_assigned(self):
        with patch.object(
            main, "context", return_value=({}, dict(offerable=False), [], [])
        ), self.assertRaises(HTTPException):
            main.check_fit("s", "1", self.q)

    def test_accept_validates_before_azure_write(self):
        from service.app import providers
        events = []
        self.o['recipientEmail'] = 'developer@example.test'
        with patch.object(main, 'MODE', 'azure'), patch.object(main, 'ADO_WRITEBACK_ENABLED', True), patch.object(providers, 'load_items', return_value=[dict(id='1', revision=4, assignee_email=None)]), patch.object(main, 'check_fit', side_effect=lambda *args: (events.append('validate') or (self.x, dict(net=8, reasons=[])))), patch.object(providers, 'azure', side_effect=lambda *args, **kwargs: events.append('assign')):
            result = main.reply('s', self.o['ref'], flow.Action(action='Accept'))
        self.assertEqual(events, ['validate', 'assign'])
        self.assertEqual(result['status'], 'Accepted')

    def test_retry_recovers_completed_azure_assignment(self):
        from service.app import providers
        self.o['recipientEmail'] = 'developer@example.test'
        with patch.object(main, 'MODE', 'azure'), patch.object(main, 'ADO_WRITEBACK_ENABLED', True), patch.object(providers, 'load_items', return_value=[dict(id='1', assignee_email='developer@example.test')]), patch.object(providers, 'azure') as write:
            result = main.reply('s', self.o['ref'], flow.Action(action='Accept'))
        self.assertEqual(result['status'], 'Accepted')
        write.assert_not_called()

    def test_unchanged_requirements_use_fresh_revision(self):
        from service.app import providers
        self.o['details'] = dict(description='Requirements', criteria='Criteria')
        current = dict(id='1', title='ticket', description='Requirements', criteria='Criteria', revision=6)
        with patch.object(main, 'MODE', 'azure'), patch.object(main, 'ADO_WRITEBACK_ENABLED', True), patch.object(providers, 'load_items', return_value=[current]), patch.object(main, 'check_fit', return_value=(self.x, dict(net=8, reasons=[]))) as check, patch.object(providers, 'azure'):
            result = main.reply('s', self.o['ref'], flow.Action(action='Accept'))
        self.assertEqual(result['status'], 'Accepted')
        self.assertEqual(check.call_args.args[2].revision, 6)

    def test_changed_requirements_block_writeback(self):
        from service.app import providers
        self.o['details'] = dict(description='Original', criteria='Criteria')
        current = dict(id='1', title='ticket', description='Changed', criteria='Criteria', revision=6)
        with patch.object(main, 'MODE', 'azure'), patch.object(main, 'ADO_WRITEBACK_ENABLED', True), patch.object(providers, 'load_items', return_value=[current]), patch.object(providers, 'azure') as write:
            with self.assertRaises(HTTPException):
                main.reply('s', self.o['ref'], flow.Action(action='Accept'))
        write.assert_not_called()
