import unittest, json
from pathlib import Path
from unittest.mock import patch
import os

with patch.dict(os.environ, DATA_MODE="demo", MONGODB_URI="mongodb://localhost"):
    from service.app import team_roles as team, matching as m
from fastapi import HTTPException


class Encoder:
    def encode_many(self, items):
        return [[1.0, 0.0] for _ in items]


class TeamTests(unittest.TestCase):
    def setUp(self):
        self.people = []
        self.records = []
        for i, (role, tracks) in enumerate(
            [
                ("Developer", ["Python", "Frontend", "AI/ML"]),
                ("Developer", ["Java"]),
                ("Developer", ["Frontend"]),
                ("QA", []),
                ("Product Owner", []),
                ("Developer", []),
            ]
        ):
            self.people.append(
                dict(
                    name=str(i),
                    id=str(i),
                    skills=[],
                    profile=team.Profile(role=role, tracks=tracks).model_dump(),
                    net=12,
                )
            )
            self.records.append(
                dict(
                    developer=str(i),
                    text="Frontend ticket component, backend ticket API and QA regression testing",
                    source="test",
                    date="",
                )
            )
        self.item = dict(
            title="Engineer accepts ticket",
            kind="User Story",
            owned=True,
            settings={"backend": "Python"},
        )

    def result(self):
        return m.rank(
            self.item,
            self.people,
            self.records,
            Encoder(),
            "unit11",
            8,
            {p["id"] for p in self.people},
        )

    def ids(self, r):
        return {d["id"] for d in self.result()["groups"][r]}

    def test_roles(self):
        self.assertEqual(self.ids("QA"), {"3"})
        self.assertEqual(self.ids("Frontend"), {"0", "2"})
        self.assertEqual(self.ids("Backend"), {"0"})
        self.assertEqual(self.result()["contacts"], ["4"])

    def test_java_override(self):
        self.item.update(title="BE | Java ticket service", kind="Task")
        self.assertEqual(self.ids("Backend"), {"1"})

    def test_unknown_frontend(self):
        self.item["settings"]["frontend"] = "React"
        self.assertIn(
            "Confirm React", self.result()["groups"]["Frontend"][0]["reasons"]
        )

    def test_sanity(self):
        self.item.update(
            title="Frontend developer sanity testing of tickets", kind="Task"
        )
        self.assertNotIn("QA", self.result()["groups"])

    def test_disabled(self):
        self.people[3]["profile"]["enabled"] = False
        self.assertFalse(self.ids("QA"))

    def test_children(self):
        self.item["children"] = [{"kind": "Task", "title": "BE | Java ticket API"}]
        self.assertEqual(self.ids("Backend"), {"1"})

    def test_multiple_entries(self):
        self.records.append(
            dict(
                developer="0",
                text="Backend ticket status and assignment",
                date="",
                source="test",
            )
        )
        self.assertEqual(len(self.result()["groups"]["Backend"][0]["examples"]), 2)

    def test_capacity_conflict(self):
        person = dict(id="1", net=8, plan=dict(work=4), mapped=True)
        team.workload(
            [person], [dict(assignee="1", kind="Task", state="New", remaining=6)]
        )
        self.assertIsNone(person["net"])

    def test_config_scope(self):
        data = json.loads(
            Path(team.__file__).with_name("thermal_roles.json").read_text()
        )

        def load(name):
            with patch.object(
                team,
                "selected_project",
                return_value=("mantix", name, "Thermal AI Team"),
            ), patch.object(team, "configuration", return_value={"profiles": {}}):
                return [
                    p["profile"]
                    for p in team.assign_profiles(
                        [dict(id="company:" + k, _employee_key=k) for k in data]
                    )
                ]

        profiles = load("Thermal AI")
        for role, n in [("Developer", 16), ("QA", 4), ("Product Owner", 1)]:
            self.assertEqual(sum(p["role"] == role for p in profiles), n)
        for tech, n in [("Python", 6), ("Frontend", 9), ("Java", 4), ("AI/ML", 6)]:
            self.assertEqual(sum(tech in p["tracks"] for p in profiles), n)
        self.assertTrue(all(p["role"] == "Unconfirmed" for p in load("other")))

    def test_reject_unknown(self):
        from service.app import company

        with patch.object(team, "MODE", "azure"), patch.object(
            company, "team", return_value=[]
        ), self.assertRaises(HTTPException):
            team.persist(
                team.Update(
                    profiles={"unknown": team.Profile()}, settings=team.Settings()
                )
            )

    def test_save_verified(self):
        from service.app import company, store

        with patch.object(team, "MODE", "azure"), patch.object(
            company,
            "team",
            return_value=[
                dict(azure_id="3", verified=True, employee=dict(employeeId="local3"))
            ],
        ), patch.object(
            team, "configuration", return_value=dict(profiles={}, revision=0)
        ), patch.object(
            store, "db"
        ) as db:
            team.persist(
                team.Update(
                    profiles={"3": team.Profile(role="QA")}, settings=team.Settings()
                )
            )
            self.assertEqual(
                db.team_config.insert_one.call_args.args[0]["data"]["profiles"][
                    "local3"
                ]["role"],
                "QA",
            )
