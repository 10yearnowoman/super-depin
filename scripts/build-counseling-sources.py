"""Build screened CareerNet case cards and PsyDT strategy counts.

Reads the audit clones when they are present. Does not import answer bodies,
identity fields, SmileChat, CPsyCounD, or KokoroChat utterances.
"""
import csv
import json
import re
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CASE_DIR = ROOT / 'knowledge-base' / 'assessment' / 'counseling-cases'
STRATEGY_PATH = ROOT / 'knowledge-base' / 'assessment' / 'dialogue-strategy' / 'psydt-strategy.json'
CAREERNET = Path('/tmp/audit-repos/careernet-data')
COUNSEL = Path('/tmp/audit-repos/CounselTraj')

GOAL_FIELDS = [
    'explore_options', 'take_action', 'understanding_purpose', 'validation_support',
    'find_resources', 'navigate_constraints', 'compare_options', 'unclear_goal',
]
DROPPED = ['answerer_id', 'answerer_location', 'asker_author_id', 'asker_location', 'answer_body', 'question_body', 'question_title']
DECISION_ZH = {
    'constraint': '现实限制下的取舍',
    'career_change': '职业转向',
    'path': '发展路径',
    'skill': '技能积累',
    'compare': '选项比较',
    'career_choice': '职业选择',
    'exploration': '职业探索',
}
DATASETS = {
    'general': 'general_public_v1.1.csv',
    'health': 'health_public_v1.1.csv',
    'technology': 'technology_public_v1.1.csv',
}


def git_commit(path):
    try:
        return subprocess.check_output(['git', '-C', str(path), 'rev-parse', 'HEAD'], text=True).strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return ''


def quality_ok(row):
    return all((row.get(field) or '').startswith(('3', '4')) for field in ('correctness', 'completeness', 'coherency'))


def decision_of(row):
    scenario = row.get('ScenarioLabels') or ''
    if (row.get('navigate_constraints') or '').strip():
        return 'constraint'
    if 'Mid-Career' in scenario:
        return 'career_change'
    if 'Career Advancement' in scenario:
        return 'path'
    if 'Skill Development' in scenario or 'Explore Skills' in (row.get('explore_options') or ''):
        return 'skill'
    if (row.get('compare_options') or '').strip():
        return 'compare'
    if 'Career Decision-Making' in scenario or 'Make a Decision' in (row.get('take_action') or ''):
        return 'career_choice'
    if 'Plan a Career Path' in (row.get('take_action') or ''):
        return 'path'
    if 'Understand a Career Path' in (row.get('explore_options') or ''):
        return 'exploration'
    return ''


def audit_priority(row):
    scenario = row.get('ScenarioLabels') or ''
    goals = ' '.join(row.get(field) or '' for field in GOAL_FIELDS)
    named = any(label in scenario for label in (
        'Career Decision-Making', 'Skill Development', 'Career Advancement', 'Mid-Career Pivots', 'Barriers',
    ))
    return named or bool((row.get('navigate_constraints') or '').strip()) or 'Understand a Career Path' in goals or 'Plan a Career Path' in goals


def localized(domain, row, decision):
    goals = [f'{field}={row[field].strip()}' for field in GOAL_FIELDS if (row.get(field) or '').strip()]
    return (
        f"原记录 {row['answer_id']}（CareerNet v1.1 {domain}，划分 {row.get('Split') or '未知'}）"
        f"的场景标签是「{row.get('ScenarioLabels') or '未标'}」。"
        f"目标字段：{'；'.join(goals) if goals else '未标'}。"
        f"推理标签是「{row.get('reasoning_label') or '未标'}」。"
        f"质量标记为正确性 {row.get('correctness') or '未标'}、完整性 {row.get('completeness') or '未标'}、连贯性 {row.get('coherency') or '未标'}。"
        f"得聘把它归入「{DECISION_ZH[decision]}」，只保留问题结构。"
        f"不采用原文里的地区事实、薪资、招聘制度或学历门槛。"
    )


def build_cases():
    if not (CAREERNET / 'Datasets').is_dir():
        print('CareerNet clone not present; left existing case files unchanged')
        return None
    screened = []
    counts = {}
    for domain, filename in DATASETS.items():
        path = CAREERNET / 'Datasets' / filename
        domain_counts = Counter()
        with path.open(newline='', encoding='utf-8') as handle:
            for row in csv.DictReader(handle):
                domain_counts['rows'] += 1
                if audit_priority(row):
                    domain_counts['audit_priority'] += 1
                    if quality_ok(row):
                        domain_counts['audit_priority_quality_ge3'] += 1
                decision = decision_of(row)
                if not decision or not quality_ok(row):
                    continue
                domain_counts[f'decision:{decision}'] += 1
                screened.append((domain, decision, row))
        counts[domain] = dict(domain_counts)
    grouped = {}
    for domain, decision, row in screened:
        grouped.setdefault((domain, decision, row.get('Split') or ''), []).append(row)
    for rows in grouped.values():
        rows.sort(key=lambda item: int(item['answer_id']))
    chosen = []
    for domain in DATASETS:
        for decision in DECISION_ZH:
            train = grouped.get((domain, decision, 'Train'), [])[:3]
            test = grouped.get((domain, decision, 'Test'), [])[:1]
            for row in train + test:
                goals = {field: row[field].strip() for field in GOAL_FIELDS if (row.get(field) or '').strip()}
                chosen.append({
                    'id': f'depin-adapted-{domain}-{row["answer_id"]}',
                    'record_layer': 'depin-adapted',
                    'source_record_id': row['answer_id'],
                    'source_question_id': row['question_id'],
                    'source_dataset': f'CareerNet v1.1 {domain}_public',
                    'source_uri': 'https://github.com/RenaissancePhilanthropy/careernet-data',
                    'license': 'CC BY 4.0',
                    'license_uri': 'https://creativecommons.org/licenses/by/4.0/',
                    'split': row.get('Split') or '',
                    'scenario_labels': [part.strip() for part in (row.get('ScenarioLabels') or '').split(';') if part.strip()],
                    'goals': goals,
                    'reasoning_label': row.get('reasoning_label') or '',
                    'quality': {
                        'correctness': row.get('correctness') or '',
                        'completeness': row.get('completeness') or '',
                        'coherency': row.get('coherency') or '',
                    },
                    'decision': decision,
                    'modification': '去掉身份、位置和问答正文；不导入劳动力薪资或就业人数；按场景、目标和推理标签做中文结构归纳，并另编号指向原 answer_id。',
                    'localized_summary': localized(domain, row, decision),
                })
    chosen.sort(key=lambda item: item['id'])
    CASE_DIR.mkdir(parents=True, exist_ok=True)
    jsonl = CASE_DIR / 'depin-adapted.jsonl'
    jsonl.write_text(''.join(json.dumps(item, ensure_ascii=False) + '\n' for item in chosen), encoding='utf-8')
    manifest = {
        'source': 'CareerNet v1.1',
        'source_uri': 'https://github.com/RenaissancePhilanthropy/careernet-data',
        'source_commit': git_commit(CAREERNET),
        'license': 'CC BY 4.0',
        'license_uri': 'https://creativecommons.org/licenses/by/4.0/',
        'identity_and_body_fields_excluded': DROPPED,
        'answer_bodies_imported': False,
        'wage_and_employment_tables_imported': False,
        'original_rows_copied': 0,
        'adapted_rows': len(chosen),
        'sampling': '每个领域、每种决策类型最多 3 条 Train 和 1 条 Test；质量三项均不低于 3；按 answer_id 升序取前面的记录。',
        'domains': counts,
        'decisions': dict(Counter(item['decision'] for item in chosen)),
    }
    (CASE_DIR / 'screen-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'CareerNet adapted cases: {len(chosen)}')
    return manifest


def build_psydt():
    path = COUNSEL / 'data' / 'psydt_derived.jsonl.gz'
    if not path.is_file():
        print('PsyDT file not present; left existing strategy file unchanged')
        return None
    import gzip
    phone = re.compile(r'1[3-9]\d{9}')
    email = re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')
    clinical = re.compile(r'抑郁|焦虑症|双相|精神分裂|诊断为|服药|自杀|创伤|心理治疗')
    counselor_acts = Counter()
    transitions = Counter()
    topics = Counter()
    privacy_hits = 0
    clinical_hits = 0
    scanned = 0
    with gzip.open(path, 'rt', encoding='utf-8') as handle:
        for line in handle:
            row = json.loads(line)
            if row.get('source_dataset') != 'PsyDTCorpus' or row.get('license') != 'Apache-2.0':
                continue
            if row.get('topic_zh') not in ('职场职业', '成长规划'):
                continue
            scanned += 1
            topics[row.get('topic_zh') or ''] += 1
            text = '\n'.join(message.get('content') or '' for message in row.get('messages') or [])
            if phone.search(text) or email.search(text):
                privacy_hits += 1
            if clinical.search(text):
                clinical_hits += 1
            previous = None
            for message in row.get('messages') or []:
                if message.get('role') == 'assistant':
                    act = message.get('dialogue_act') or 'Unknown'
                    counselor_acts[act] += 1
                    if previous:
                        transitions[f'{previous} -> {act}'] += 1
                    previous = act
                elif message.get('role') == 'user':
                    previous = f"user:{message.get('dialogue_act') or 'Unknown'}"
    payload = {
        'source_dataset': 'PsyDTCorpus',
        'derived_via': 'CounselTraj psydt_derived.jsonl.gz',
        'source_commit': git_commit(COUNSEL),
        'license': 'Apache-2.0',
        'topics_scanned': dict(topics),
        'dialogues_scanned': scanned,
        'privacy_pattern_hits': privacy_hits,
        'clinical_keyword_hits': clinical_hits,
        'utterance_text_imported': False,
        'excluded_corpora': ['SmileChat', 'CPsyCounD', 'KokoroChat'],
        'exclusion_reason': '抽查发言是心理咨询中的压力、后悔和适应讨论。即使去掉临床词，会话结构仍是治疗对话。得聘只保留对话行为计数和转移，不导入发言正文。',
        'counselor_act_counts': dict(counselor_acts.most_common()),
        'top_transitions': [{'transition': key, 'count': value} for key, value in transitions.most_common(12)],
    }
    STRATEGY_PATH.parent.mkdir(parents=True, exist_ok=True)
    STRATEGY_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'PsyDT dialogues scanned: {scanned}; utterances imported: 0')
    return payload


if __name__ == '__main__':
    build_cases()
    build_psydt()
