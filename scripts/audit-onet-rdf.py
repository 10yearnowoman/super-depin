"""Stream the supplied O*NET 31.0 RDF ZIP and compare with imported text cards.

Usage: python scripts/audit-onet-rdf.py /path/to/db_31_0_rdfxml.zip
The large ZIP is read locally; only a compact provenance record is committed.
"""
import hashlib
import json
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'knowledge-base/shared/05-occupations/onet-rdf-31.0-audit.json'
NS = '{https://www.onetcenter.org/rdf/schema/onet/}'
RESOURCE = '{http://www.w3.org/1999/02/22-rdf-syntax-ns#}resource'


def records(stream, name):
    parser = ET.iterparse(stream, events=('start', 'end'))
    _, root = next(parser)
    for event, element in parser:
        if event == 'end' and element.tag == NS + name:
            yield element
            root.clear()


def audit(path):
    path = Path(path)
    cards_text = (ROOT / 'shared/career-knowledge/cards.mjs').read_text(encoding='utf-8')
    cards = json.loads(cards_text.split('export const cards = ', 1)[1])
    existing = {row[0]: row for row in cards}
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        occupation_file = next(name for name in names if name.endswith('/Occupation.rdf'))
        task_file = next(name for name in names if name.endswith('/Task.rdf'))
        occupations = {}
        with archive.open(occupation_file) as source:
            for element in records(source, 'Occupation'):
                code = element.findtext(NS + 'onetSOCCode')
                if code in occupations:
                    raise ValueError('Duplicate O*NET-SOC code: ' + code)
                occupations[code] = {
                    'title': element.findtext(NS + 'title'),
                    'task_refs': {item.attrib[RESOURCE] for item in element.findall(NS + 'hasTask')},
                }
        task_count = 0
        with archive.open(task_file) as source:
            for _ in records(source, 'Task'):
                task_count += 1
    missing = sorted(occupations.keys() - existing.keys())
    extra = sorted(existing.keys() - occupations.keys())
    title_diff = sorted(code for code in occupations.keys() & existing.keys()
                        if occupations[code]['title'] != existing[code][1])
    if missing or extra or title_diff:
        raise ValueError(f'RDF/text mismatch: missing={missing[:5]}, extra={extra[:5]}, title={title_diff[:5]}')
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return {
        'source': 'O*NET 31.0 RDF/XML, user-supplied db_31_0_rdfxml.zip',
        'zip_sha256': digest.hexdigest(),
        'occupations': len(occupations),
        'tasks': task_count,
        'text_cards': len(cards),
        'code_title_mismatches': 0,
        'scope': 'Code and title parity only. Descriptions, tasks, ratings and relationships are not compared.',
        'use': 'RDF corroborates the existing O*NET 31.0 text index; U.S. occupational descriptions are not China hiring rules.',
    }


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    result = audit(sys.argv[1])
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Compared {result["occupations"]} occupations, {result["tasks"]} tasks; codes and titles match.')
