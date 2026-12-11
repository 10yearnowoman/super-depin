"""Student-facing career text comes from the shared Node report builder."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def shared_sections(student, result):
    profile = {
        'name': student.get('name') or '',
        'school': student.get('school') or '',
        'major': student.get('major') or '',
        'grade': student.get('grade') or student.get('year') or '',
        'direction': student.get('direction') or student.get('target') or '',
        'experience': student.get('experience') or '',
        'question': student.get('question') or '',
        'city': student.get('city') or '',
    }
    payload = {
        'profile': profile,
        'includeScript': True,
        'result': {
            'version': result.get('version', ''),
            'scores': result['scores'],
            'r_code': result.get('r_code', ''),
            'top_values': result.get('top_values', []),
        },
    }
    completed = subprocess.run(
        ['node', 'shared/career-knowledge/cli.mjs'],
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        capture_output=True,
        cwd=ROOT,
        timeout=20,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError((completed.stderr or 'career report failed').strip()[:500])
    report = json.loads(completed.stdout)
    report.pop('probe_log', None)
    report.pop('probe_decision', None)
    return report
