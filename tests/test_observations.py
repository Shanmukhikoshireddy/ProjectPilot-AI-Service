import os
from unittest.mock import patch

from service.app.observations import observation_config, parse_page


def test_parse_page_extracts_observable_evidence_without_running_a_browser():
    page = parse_page(
        """<html><head><title>Customer management</title><script>secret()</script></head>
        <body><h1>Customers</h1><button>Add customer</button><label>Search</label>
        <input placeholder='Search customers'><a href='/customers/42'>Open customer</a>
        <p>Customer list is available.</p></body></html>""",
        "http://synthetic.local/customers",
    )
    assert page["title"] == "Customer management"
    assert page["headings"] == ["Customers"]
    assert "Add customer" in page["controls"]
    assert {"text": "Open customer", "path": "/customers/42"} in page["links"]
    assert "secret" not in page["text"]


def test_observation_configuration_is_backend_only_and_disabled_by_default():
    with patch.dict(os.environ, {}, clear=False):
        for key in ("OBSERVED_APP_URL", "OBSERVED_APP_PATHS", "OBSERVATION_ENABLED", "OBSERVATION_SCREENSHOTS_ENABLED"):
            os.environ.pop(key, None)
        config = observation_config()
    assert config == {"enabled": False, "configured": False, "paths": [], "screenshots_enabled": False}


def test_observation_paths_are_relative_and_explicit():
    with patch.dict(os.environ, {
        "OBSERVED_APP_URL": "http://synthetic.local",
        "OBSERVED_APP_PATHS": "/,/customers,/reports",
        "OBSERVATION_ENABLED": "false",
        "OBSERVATION_SCREENSHOTS_ENABLED": "false",
    }):
        config = observation_config()
    assert config["paths"] == ["/", "/customers", "/reports"]
