import json

from app.services.interrupted_work_service import (
    MESSAGE,
    close_interrupted_work,
    close_work_from_dead_server,
)


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))


def project(root, name, statuses, **manifest):
    write(root / name / "project.json", {"project_id": name, **manifest})
    write(root / name / "jobs.json", [{"job_id": "j", "overall_status": "Running", "tasks": [
        {"algorithm_id": f"A{i}", "status": status, "process_pid": 1} for i, status in enumerate(statuses)
    ]}])


def job(root, name):
    return json.loads((root / name / "jobs.json").read_text())[0]


def test_a_restart_closes_work_nobody_will_finish(tmp_path):
    project(tmp_path, "cut", ["Completed", "Running", "Queued", "Stopping"])
    simulation = tmp_path / "cut/scopes/group_a/perturbations/runs/r/status.json"
    write(simulation, {"run_id": "r", "status": "Running"})
    write(tmp_path / "cut/pseudotime_estimation.json", {"status": "Completed"})

    close_interrupted_work(tmp_path)

    closed = job(tmp_path, "cut")
    assert [task["status"] for task in closed["tasks"]] == ["Completed", "Failed", "Failed", "Stopped"]
    assert closed["overall_status"] == "Failed"
    assert closed["tasks"][1]["error_message"] == MESSAGE and "process_pid" not in closed["tasks"][1]
    assert json.loads(simulation.read_text()) == {
        "run_id": "r", "status": "Failed", "progress_label": "Failed", "error_message": MESSAGE}
    assert json.loads((tmp_path / "cut/pseudotime_estimation.json").read_text()) == {"status": "Completed"}


def test_finished_and_uploading_projects_are_left_alone(tmp_path):
    project(tmp_path, "done", ["Completed"])
    project(tmp_path, "uploading", ["Queued"], upload_status="waiting_for_upload")
    before = {name: (tmp_path / name / "jobs.json").read_bytes() for name in ("done", "uploading")}
    close_interrupted_work(tmp_path)
    assert before == {name: (tmp_path / name / "jobs.json").read_bytes() for name in before}


def test_an_interrupted_rerun_keeps_the_earlier_result(tmp_path):
    project(tmp_path, "rerun", ["Running"])
    write(tmp_path / "rerun/results/A0/result.json", {})
    saved = job(tmp_path, "rerun")
    saved["tasks"][0]["preserved_result_path"] = "results/A0/result.json"
    write(tmp_path / "rerun/jobs.json", [saved])
    close_interrupted_work(tmp_path)
    task = job(tmp_path, "rerun")["tasks"][0]
    assert task["status"] == "Completed" and task["latest_attempt_status"] == "Failed"


def test_work_of_another_live_server_is_left_alone(tmp_path):
    first = close_work_from_dead_server(tmp_path)
    project(tmp_path, "live", ["Running"])
    second = close_work_from_dead_server(tmp_path)
    assert job(tmp_path, "live")["tasks"][0]["status"] == "Running"
    first.close()
    second.close()
    close_work_from_dead_server(tmp_path).close()
    assert job(tmp_path, "live")["tasks"][0]["status"] == "Failed"
