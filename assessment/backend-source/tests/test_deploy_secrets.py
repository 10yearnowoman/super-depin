import sqlite3
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
LOCAL_TEST_ROOT = BACKEND.parents[1] / "_local_inputs"
LOCAL_TEST_ROOT.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(BACKEND))

from deploy.ensure_runtime_secrets import SECRET_NAMES, ensure_runtime_secrets


def _values(path):
    result = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        name, separator, value = line.partition("=")
        if separator:
            result[name] = value
    return result


def test_missing_runtime_secrets_are_generated_once_and_preserved():
    with tempfile.TemporaryDirectory(dir=LOCAL_TEST_ROOT) as directory:
        env_path = Path(directory) / ".env"
        env_path.write_text("DOMAIN=example.invalid\nDEPIN_ADMIN_PASSWORD=existing-admin-secret\n", encoding="utf-8")

        ensure_runtime_secrets(env_path)
        first = _values(env_path)
        ensure_runtime_secrets(env_path)
        second = _values(env_path)

        assert all(len(first[name]) >= 40 for name in SECRET_NAMES)
        assert all(not first[name].startswith("CHANGE_ME") for name in SECRET_NAMES)
        assert {name: first[name] for name in SECRET_NAMES} == {name: second[name] for name in SECRET_NAMES}
        assert second["DOMAIN"] == "example.invalid"
        assert second["DEPIN_ADMIN_PASSWORD"] == "existing-admin-secret"


def test_placeholders_are_replaced_without_changing_other_settings():
    with tempfile.TemporaryDirectory(dir=LOCAL_TEST_ROOT) as directory:
        env_path = Path(directory) / ".env"
        env_path.write_text(
            "DOMAIN=example.invalid\n"
            "DEPIN_INTERNAL_API_KEY=CHANGE_ME_TO_A_RANDOM_SERVER_ONLY_KEY\n"
            "DEPIN_ACCESS_CODE_SECRET=\n",
            encoding="utf-8",
        )

        ensure_runtime_secrets(env_path)
        values = _values(env_path)

        assert all(len(values[name]) >= 40 for name in SECRET_NAMES)
        assert values["DOMAIN"] == "example.invalid"


def test_existing_submissions_require_the_original_access_code_secret():
    with tempfile.TemporaryDirectory(dir=LOCAL_TEST_ROOT) as directory:
        root = Path(directory)
        env_path = root / ".env"
        database_path = root / "assessment.sqlite3"
        original = "DOMAIN=example.invalid\nDEPIN_ACCESS_CODE_SECRET=CHANGE_ME_TO_A_RANDOM_PERSISTENT_SECRET\n"
        env_path.write_text(original, encoding="utf-8")
        connection = sqlite3.connect(database_path)
        try:
            connection.execute("CREATE TABLE assessment_submissions (submission_id TEXT PRIMARY KEY)")
            connection.execute("INSERT INTO assessment_submissions VALUES ('synthetic-test-record')")
            connection.commit()
        finally:
            connection.close()

        with pytest.raises(RuntimeError, match="original DEPIN_ACCESS_CODE_SECRET"):
            ensure_runtime_secrets(env_path, database_path)

        assert env_path.read_text(encoding="utf-8") == original
