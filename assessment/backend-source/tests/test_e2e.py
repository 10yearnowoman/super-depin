import importlib
import json
import os
import re
import sqlite3
import sys
import tempfile
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND = Path(__file__).resolve().parents[1]
LOCAL_TEST_ROOT = BACKEND.parents[1] / "_local_inputs"
LOCAL_TEST_ROOT.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(BACKEND))


@contextmanager
def application_context():
    with tempfile.TemporaryDirectory(dir=LOCAL_TEST_ROOT) as temp_dir:
        values = {
            "DEPIN_DATA_DIR": temp_dir,
            "DEPIN_ADMIN_PASSWORD": "local-test-admin-password-only",
            "DEPIN_INTERNAL_API_KEY": "local-test-internal-key-only",
            "DEPIN_ACCESS_CODE_SECRET": "local-test-access-code-secret-only-32-bytes",
            "PUBLIC_ORIGIN": "http://127.0.0.1:8765",
            "DEPIN_HTTPS": "0",
        }
        previous = {key: os.environ.get(key) for key in values}
        os.environ.update(values)
        sys.modules.pop("app", None)
        module = importlib.import_module("app")
        try:
            with TestClient(module.app) as client:
                yield client, Path(temp_dir), module
        finally:
            sys.modules.pop("app", None)
            for key, value in previous.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value


def call(client, method, path, **kwargs):
    headers = kwargs.pop("headers", {})
    headers.setdefault("X-Requested-With", "DEPIN")
    return client.request(method, path, headers=headers, **kwargs)


@contextmanager
def sqlite_connection(path):
    connection = sqlite3.connect(path)
    try:
        yield connection
    finally:
        connection.close()


def submission(name="林同学", submission_key=None, answers=None):
    from questions import QS

    if answers is None:
        answers = {q["id"]: (i % 5) + 1 for i, q in enumerate(QS)}
    return {
        "submission_key": str(submission_key or uuid.uuid4()),
        "instrument_version": "depin-standard-104-v1.0",
        "profile": {
            "name": name,
            "school": f"{name}的测试大学",
            "major": "新闻学",
            "grade": "大二",
            "city": "北京",
            "direction": "传媒运营",
            "experience": "测试用虚构项目经历",
            "question": "测试用目标岗位问题",
        },
        "answers": answers,
        "consent": True,
    }


def submit(client, payload):
    return call(client, "POST", "/api/assessment/submit", json=payload)


def resolve(client, access_code, api_key=None):
    headers = {}
    if api_key is not None:
        headers["X-Internal-API-Key"] = api_key
    return call(
        client,
        "POST",
        "/api/internal/assessment/resolve",
        headers=headers,
        json={"access_code": access_code},
    )


def test_p0_full_submit_persist_score_resolve_and_idempotent_retry():
    from questions import score

    with application_context() as (client, data_dir, _):
        page = client.get("/assessment")
        assert page.status_code == 200
        assert "/api/assessment/submit" in page.text
        assert "demoFill" not in page.text
        assert "makeCode" not in page.text
        assert '"keyed"' not in page.text
        assert "local-test-internal-key-only" not in page.text

        payload = submission()
        submitted = submit(client, payload)
        assert submitted.status_code == 200, submitted.text
        receipt = submitted.json()
        assert set(receipt) == {"access_code", "submitted_at"}
        code = receipt["access_code"]
        assert re.fullmatch(r"DP-(?:[A-Z2-9]{4}-){4}[A-Z2-9]{4}", code)
        assert "result" not in receipt and "scores" not in receipt

        db_path = data_dir / "assessment.sqlite3"
        with sqlite_connection(db_path) as conn:
            row = conn.execute(
                "SELECT submission_id, student_id, access_code_digest, profile_json, "
                "result_json, instrument_version, consent_version FROM assessment_submissions"
            ).fetchone()
            assert row is not None
            assert row[0] and row[1].startswith("STU-")
            assert row[2] and code not in row[2]
            assert json.loads(row[3]) == payload["profile"]
            assert json.loads(row[4]) == score(payload["answers"])
            assert row[5] == "depin-standard-104-v1.0"
            assert row[6] == "depin-assessment-privacy-v1"
            assert conn.execute(
                "SELECT COUNT(*) FROM assessment_answers WHERE submission_id=?", (row[0],)
            ).fetchone()[0] == 104
            assert conn.execute("SELECT COUNT(*) FROM assessment_submissions").fetchone()[0] == 1
        assert code.encode("ascii") not in db_path.read_bytes()

        no_auth = resolve(client, code)
        assert no_auth.status_code == 401
        authorized = resolve(client, code, "local-test-internal-key-only")
        assert authorized.status_code == 200
        resolved = authorized.json()
        assert resolved["profile"] == payload["profile"]
        assert resolved["answers"] == payload["answers"]
        assert resolved["result"] == score(payload["answers"])
        assert resolved["instrument_version"] == payload["instrument_version"]
        assert resolved["student_id"] == row[1]
        assert resolve(client, code, "local-test-internal-key-only").json() == resolved

        retry = submit(client, payload)
        assert retry.status_code == 200
        assert retry.json() == receipt
        with sqlite_connection(db_path) as conn:
            assert conn.execute("SELECT COUNT(*) FROM assessment_submissions").fetchone()[0] == 1
            assert conn.execute(
                "SELECT COUNT(*) FROM assessment_answers WHERE submission_id=?", (row[0],)
            ).fetchone()[0] == 104
            events = [entry[0] for entry in conn.execute(
                "SELECT event FROM assessment_access_audit ORDER BY occurred_at, event"
            ).fetchall()]
            assert events.count("submitted") == 1
            assert events.count("submit_retry") == 1
            assert events.count("resolved") == 2

        changed = json.loads(json.dumps(payload))
        changed["answers"]["R001"] = 5 if changed["answers"]["R001"] != 5 else 1
        assert submit(client, changed).status_code == 409
        assert not list((data_dir / "reports").rglob("*")) if (data_dir / "reports").exists() else True


def test_p0_rejects_incomplete_invalid_and_unconsented_submissions():
    with application_context() as (client, data_dir, _):
        complete = submission()
        missing = json.loads(json.dumps(complete))
        missing["answers"].pop("B050")
        assert submit(client, missing).status_code == 422

        extra = json.loads(json.dumps(complete))
        extra["answers"]["X999"] = 3
        assert submit(client, extra).status_code == 422

        invalid = json.loads(json.dumps(complete))
        invalid["answers"]["B001"] = True
        assert submit(client, invalid).status_code == 422

        no_consent = json.loads(json.dumps(complete))
        no_consent["consent"] = False
        assert submit(client, no_consent).status_code == 400

        with sqlite_connection(data_dir / "assessment.sqlite3") as conn:
            assert conn.execute("SELECT COUNT(*) FROM assessment_submissions").fetchone()[0] == 0
            assert conn.execute("SELECT COUNT(*) FROM assessment_answers").fetchone()[0] == 0


def test_p0_codes_isolate_two_students_and_unknown_codes_share_one_error():
    with application_context() as (client, data_dir, _):
        first = submission("甲同学")
        second_answers = {key: 6 - value for key, value in first["answers"].items()}
        second = submission("乙同学", answers=second_answers)
        first_receipt = submit(client, first).json()
        second_receipt = submit(client, second).json()
        assert first_receipt["access_code"] != second_receipt["access_code"]

        api_key = "local-test-internal-key-only"
        first_record = resolve(client, first_receipt["access_code"], api_key).json()
        second_record = resolve(client, second_receipt["access_code"], api_key).json()
        assert first_record["profile"]["name"] == "甲同学"
        assert first_record["answers"] == first["answers"]
        assert second_record["profile"]["name"] == "乙同学"
        assert second_record["answers"] == second_answers

        unknown_a = resolve(client, "not-a-real-code", api_key)
        unknown_b = resolve(client, "DP-AAAA-BBBB-CCCC-DDDD-EEEE", api_key)
        assert unknown_a.status_code == unknown_b.status_code == 404
        assert unknown_a.json() == unknown_b.json() == {"detail": "访问码无效或不存在"}
        assert "甲同学" not in unknown_a.text and "乙同学" not in unknown_b.text
        with sqlite_connection(data_dir / "assessment.sqlite3") as conn:
            assert conn.execute("SELECT COUNT(*) FROM assessment_submissions").fetchone()[0] == 2


def test_p0_concurrent_double_submit_returns_one_receipt_and_one_record():
    with application_context() as (client, data_dir, module):
        payload = submission()

        def send():
            with TestClient(module.app) as parallel_client:
                response = submit(parallel_client, payload)
                return response.status_code, response.json()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: send(), range(2)))
        assert [status for status, _ in results] == [200, 200]
        assert results[0][1] == results[1][1]
        with sqlite_connection(data_dir / "assessment.sqlite3") as conn:
            assert conn.execute("SELECT COUNT(*) FROM assessment_submissions").fetchone()[0] == 1
            assert conn.execute("SELECT COUNT(*) FROM assessment_answers").fetchone()[0] == 104


def test_p0_internal_resolve_requires_server_key_and_limits_guesses():
    with application_context() as (client, _, _):
        code = "DP-AAAA-BBBB-CCCC-DDDD-EEEE"
        assert resolve(client, code).status_code == 401
        assert resolve(client, code, "wrong-key").status_code == 401
        for _ in range(18):
            response = resolve(client, code)
            assert response.status_code == 401
        assert resolve(client, code).status_code == 429


def test_p0_internal_resolve_rate_limits_access_code_guessing():
    with application_context() as (client, _, _):
        api_key = "local-test-internal-key-only"
        for _ in range(30):
            assert resolve(client, "DP-AAAA-BBBB-CCCC-DDDD-EEEE", api_key).status_code == 404
        assert resolve(client, "DP-AAAA-BBBB-CCCC-DDDD-EEEE", api_key).status_code == 429
