"""Create missing assessment service secrets without rotating existing ones."""
from __future__ import annotations

import secrets
import sqlite3
import sys
from pathlib import Path

SECRET_NAMES = ("DEPIN_INTERNAL_API_KEY", "DEPIN_ACCESS_CODE_SECRET")


def _is_configured(value: str) -> bool:
    value = value.strip().strip('"').strip("'")
    return bool(value) and not value.startswith(("CHANGE_ME", "replace-with-"))


def _database_has_submissions(database_path: Path | None) -> bool:
    if database_path is None or not database_path.exists():
        return False
    try:
        connection = sqlite3.connect(database_path.resolve().as_uri() + "?mode=ro", uri=True)
        try:
            return connection.execute("SELECT 1 FROM assessment_submissions LIMIT 1").fetchone() is not None
        finally:
            connection.close()
    except sqlite3.OperationalError as error:
        if "no such table" in str(error).lower():
            return False
        raise RuntimeError(
            "Cannot verify the existing assessment database; refusing to generate a new access-code secret."
        ) from None


def ensure_runtime_secrets(env_path: Path, database_path: Path | None = None) -> None:
    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
    existing: dict[str, str] = {}
    for line in lines:
        name, separator, value = line.partition("=")
        if separator and name in SECRET_NAMES and _is_configured(value):
            existing[name] = value.strip()

    if not _is_configured(existing.get("DEPIN_ACCESS_CODE_SECRET", "")) and _database_has_submissions(database_path):
        raise RuntimeError(
            "Existing assessment submissions require the original DEPIN_ACCESS_CODE_SECRET; restore it before continuing."
        )

    replacements = {name: existing.get(name) or secrets.token_urlsafe(32) for name in SECRET_NAMES}
    output: list[str] = []
    written: set[str] = set()
    for line in lines:
        name, separator, _ = line.partition("=")
        if separator and name in SECRET_NAMES:
            if name not in written:
                output.append(f"{name}={replacements[name]}")
                written.add(name)
            continue
        output.append(line)
    for name in SECRET_NAMES:
        if name not in written:
            output.append(f"{name}={replacements[name]}")

    env_path.write_text("\n".join(output) + "\n", encoding="utf-8")
    try:
        env_path.chmod(0o600)
    except OSError:
        pass


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        raise SystemExit("Usage: ensure_runtime_secrets.py PATH_TO_ENV [PATH_TO_ASSESSMENT_DB]")
    ensure_runtime_secrets(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) == 3 else None)
