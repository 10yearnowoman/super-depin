"""PDF, PPTX, and talk track rendered from the shared eight-section report."""
import json
from pathlib import Path
from career_report import shared_sections
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor

try:
    from os import getenv
    font_path = getenv('DEPIN_CJK_FONT', '/usr/share/fonts/truetype/arphic-gbsn00lp/gbsn00lp.ttf')
    pdfmetrics.registerFont(TTFont('DepinCN', font_path))
    PDF_FONT = 'DepinCN'
except Exception:
    try:
        pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))
        PDF_FONT = 'STSong-Light'
    except Exception:
        PDF_FONT = 'Helvetica'

BLUE = HexColor('#173F7B')
GRAY = HexColor('#63758C')
C_R = (18, 61, 119)
C_B = (38, 110, 189)
C_G = (92, 111, 135)


def _write(c, x, y, text, size=10, color=GRAY):
    c.setFont(PDF_FONT, size)
    c.setFillColor(color)
    c.drawString(x, y, str(text))


def _para(c, text, x, y, width=42, sz=10, leading=16):
    for paragraph in str(text).split('\n'):
        if not paragraph:
            y -= 10
            continue
        for index in range(0, len(paragraph), width):
            _write(c, x, y, paragraph[index:index + width], sz)
            y -= leading
    return y


def make_pdf(path, student, result, report):
    c = canvas.Canvas(str(path), pagesize=(595, 842))
    c.setTitle('得聘｜职业发展测评解读报告')
    name = student.get('name') or '同学'
    page = 0

    def header(title):
        nonlocal page
        page += 1
        c.setFillColor(BLUE)
        c.rect(0, 790, 595, 52, fill=1, stroke=0)
        _write(c, 36, 810, 'DEPIN CAREER    得聘职业测评', 13, HexColor('#FFFFFF'))
        _write(c, 36, 758, title, 18, BLUE)
        _write(c, 37, 32, f'得聘职业测评 · 标准104题 v1.0    /    第 {page} 页', 8, GRAY)
        c.setStrokeColor(HexColor('#E4E9F2'))
        c.line(36, 50, 559, 50)

    header('职业发展测评报告')
    y = 730
    y = _para(c, f"学生：{name}    院校：{student.get('school', '未填写')}    专业：{student.get('major', '未填写')}", 37, y, width=46, sz=11)
    y = _para(c, '本报告按八节讨论兴趣、行为方式和价值，不计算综合分，也不把美国职业资料写成中国招聘事实。', 37, y - 8, width=46, sz=10)
    for section in report['sections']:
        if y < 120:
            c.showPage()
            header(section['title'])
            y = 730
        _write(c, 37, y - 18, section['title'], 13, BLUE)
        y = _para(c, section['body'], 37, y - 40, width=46, sz=9, leading=14)
        y -= 8
    c.save()


def add_text(slide, text, x, y, w, h, size=20, bold=False, color=C_R):
    frame = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h)).text_frame
    frame.word_wrap = True
    frame.clear()
    paragraph = frame.paragraphs[0]
    paragraph.text = str(text)
    paragraph.font.size = Pt(size)
    paragraph.font.bold = bold
    paragraph.font.name = 'Microsoft YaHei'
    paragraph.font.color.rgb = RGBColor(*color)
    return frame


def make_pptx(path, student, result, report):
    presentation = Presentation()
    presentation.slide_width = Inches(13.333)
    presentation.slide_height = Inches(7.5)
    name = student.get('name', '同学')
    slides = [('职业发展测评', f"{name} · {student.get('school', '')} · {student.get('major', '')}")]
    slides.extend((section['title'], section['body'][:700]) for section in report['sections'])
    for index, (title, body) in enumerate(slides, start=1):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        background = slide.background.fill
        background.solid()
        background.fore_color.rgb = RGBColor(248, 251, 255)
        add_text(slide, 'DEPIN CAREER  |  得聘职业测评', .7, .38, 8, .3, 12, False, C_B)
        add_text(slide, title, .7, 1.05, 11, .7, 28, True, C_R)
        add_text(slide, body, .7, 2.0, 11.6, 4.5, 16, False, C_G)
        add_text(slide, f'标准104题     {name}     / {index:02d}', .7, 6.9, 10, .3, 12, False, C_G)
    presentation.save(str(path))


def make_script(path, student, result, report):
    name = student.get('name', '同学')
    lines = [
        '得聘 · 职业测评沟通提纲',
        f"学生：{name}  学校：{student.get('school', '')}  专业：{student.get('major', '')}",
        f"测评版本：{result.get('version', '')}",
        '',
        '八节内容与页面报告相同。美国职业标题不是中国招聘事实，也不连接公司产品。',
        '',
    ]
    for section in report['sections']:
        lines.extend([section['title'], section['body'], '【顾问记录】学生补充／已确认事实／未核实事项：____________________', ''])
    path.write_text('\n'.join(lines), encoding='utf-8')


def generate_bundle(folder, student, result, report=None):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    report = report or shared_sections(student, result)
    files = {
        'pdf': folder / '职业发展测评解读.pdf',
        'pptx': folder / '职业规划建议_可编辑.pptx',
        'script': folder / '腾讯会议30分钟逐字稿.txt',
        'json': folder / '测评结果_结构化.json',
    }
    make_pdf(files['pdf'], student, result, report)
    make_pptx(files['pptx'], student, result, report)
    make_script(files['script'], student, result, report)
    public_student = {key: value for key, value in student.items() if key not in ('phone', 'pin', 'token')}
    files['json'].write_text(json.dumps({'student': public_student, 'result': result, 'career_report': report}, ensure_ascii=False, indent=2), encoding='utf-8')
    return {key: str(value) for key, value in files.items()}
