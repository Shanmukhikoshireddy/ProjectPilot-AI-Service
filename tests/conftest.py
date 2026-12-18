"""Select an isolated database before importing any ProjectPilot modules."""

import os
import sys
from uuid import uuid4

os.environ["DATA_MODE"] = "demo"
os.environ["ADO_WRITEBACK_ENABLED"] = "false"

os.environ["MONGODB_DATABASE"] = "projectpilot_test_" + uuid4().hex

os.environ["MONGODB_URI"] = os.environ.get(
    "PROJECTPILOT_TEST_URI",
    "mongodb://127.0.0.1:27017/?directConnection=true"
)


def pytest_sessionfinish(session, exitstatus):
    store = sys.modules.get("service.app.store")

    if (
        store
        and store.db.name == os.environ["MONGODB_DATABASE"]
        and store.db.name.startswith("projectpilot_test_")
        and getattr(session.config, "_pp_seeded", False)
    ):
        store.client.drop_database(store.db.name)
