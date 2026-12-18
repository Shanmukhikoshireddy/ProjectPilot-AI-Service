"""Project-wide story selection must not inherit the planning sprint."""
from unittest.mock import patch

from service.app import providers


def test_backlog_keeps_new_unassigned_stories_across_iterations():
    rows = [
        dict(id="1", kind="User Story", state="New", owned=False, iterationPath="Project\\Sprint A"),
        dict(id="2", kind="User Story", state="New", owned=False, iterationPath="Project\\Sprint B"),
        dict(id="3", kind="User Story", state="New", owned=False, iterationPath="Project"),
        dict(id="4", kind="User Story", state="Active", owned=False),
        dict(id="5", kind="User Story", state="New", owned=True),
        dict(id="6", kind="Task", state="New", owned=False),
    ]
    with patch.object(providers, "azure", return_value={"workItems": [{"id": i} for i in range(1, 7)]}), patch.object(providers, "load_items", return_value=rows) as load:
        result = providers.backlog()
    assert [r["id"] for r in result] == ["1", "2", "3"]
    load.assert_called_once_with([1, 2, 3, 4, 5, 6])
    assert all(providers.eligible_story(r) for r in result)


def test_backlog_query_is_project_wide_and_strict():
    with patch.dict(providers.os.environ, ADO_PAT="synthetic-test-token"), patch.object(providers, "selected_project", return_value=("example", "Project", "Team")), patch.object(providers.httpx, "request") as request:
        request.return_value.is_success = True
        request.return_value.json.return_value = {"workItems": []}
        providers.azure("backlog")
    query = request.call_args.kwargs["json"]["query"]
    assert "[System.TeamProject] = @project" in query
    assert "[System.State] = 'New'" in query
    assert "[System.AssignedTo] = ''" in query
    assert "[System.WorkItemType] = 'User Story'" in query
    assert "IterationPath" not in query


def test_assigned_tasks_include_parent_story_outside_current_sprint():
    task = dict(id="2", kind="Task", parentIds=["1"], childIds=[], assignee_email="dev@example.test")
    story = dict(id="1", kind="User Story", parentIds=[], childIds=["2"], iterationPath="Project\\Future")
    with patch.object(providers, "azure", return_value={"workItems": [{"id": 2}]}), patch.object(providers, "load_items", side_effect=[[task], [story]]) as load:
        rows = providers.assigned_items("dev@example.test")
    assert len(rows) == 2
    assert rows[1]["children"][0]["id"] == "2"
    assert load.call_args_list[0].args == ([2],)
    assert load.call_args_list[1].args == ([1],)
