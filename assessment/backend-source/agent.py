"""Assessment narrative is the shared eight-section report.
Sales prompts, prices, and private job pools are not loaded.
"""
from career_report import shared_sections


def create_diagnosis(student, result, jd_text=''):
    report = shared_sections(student, result)
    note = '调用方另附了岗位文本。它不进入八节报告，也不能当成已核实的中国招聘。' if str(jd_text or '').strip() else ''
    return {'mode': 'shared', 'career_report': report, 'content': {'sections': report['sections'], 'note': note}}
