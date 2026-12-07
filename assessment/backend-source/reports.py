"""Self-contained deliverable production: PDF + editable PPTX + consultant talk track.
Uses local font fallback; never calls overseas services for document generation.
"""
import json, textwrap
from pathlib import Path
from datetime import datetime
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from pptx import Presentation
from pptx.util import Inches,Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from questions import DIM_NAMES,DESCS

try:
    from os import getenv
    font_path=getenv('DEPIN_CJK_FONT','/usr/share/fonts/truetype/arphic-gbsn00lp/gbsn00lp.ttf')
    pdfmetrics.registerFont(TTFont('DepinCN',font_path));PDF_FONT='DepinCN'
except Exception:
    try:pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'));PDF_FONT='STSong-Light'
    except Exception:PDF_FONT='Helvetica' 
BLUE=HexColor('#173F7B'); GRAY=HexColor('#63758C'); LIGHT=HexColor('#EAF1FA')
C_R=(18,61,119); C_B=(38,110,189); C_G=(92,111,135)

CAREERS={
'R':['智能制造与工程技术','设备研发与工业系统'],
'I':['数据分析与研究','专业技术与研究支持'],
'A':['内容创作与品牌设计','影视传媒与数字创意'],
'S':['教育培训与专业咨询','客户服务与组织支持'],
'E':['商业运营与市场发展','项目管理与商务拓展'],
'C':['财务审计与流程管理','银行运营与风险控制'],
}
JOB_EXAMPLES={
'R':['小米 · 硬件测试/工程岗位','中国建筑 · 工程技术岗','一汽大众 · 自动化工程方向'],
'I':['美团 · 数据分析方向','网易 · 技术研究方向','中金公司 · 行业研究方向'],
'A':['蓝色光标 · 品牌传播方向','央视网 · 内容制作方向','小米 · 视觉设计方向'],
'S':['教育机构 · 课程研发方向','企业人力资源 · 组织发展方向','专业咨询机构 · 咨询助理'],
'E':['美团 · 商业运营方向','京东 · 市场运营方向','小米 · 国际市场方向'],
'C':['安永 · 审计方向','国有商业银行 · 综合业务方向','央国企 · 财务管理方向'],
}
SKILLS={'R':'专业软件、设备操作、工程项目成果','I':'统计、研究方法、项目报告或数据作品','A':'作品集、创意过程与商业交付案例','S':'沟通、教学辅导、组织协作成果','E':'行业调研、商业分析与项目执行','C':'表格数据、规范流程、财务与业务系统'}


def student_summary(student, result):
    s=result['scores']; top=sorted(s['RIASEC'],key=lambda k:-s['RIASEC'][k]); v=sorted(s['VALUES'],key=lambda k:-s['VALUES'][k]);
    p1,p2=top[:2];
    return {'primary':CAREERS[p1][0],'secondary':CAREERS[p2][0],'top_r':top[:3], 'top_v':v[:3],
            'examples':JOB_EXAMPLES[p1]+JOB_EXAMPLES[p2][:1],
            'skills':SKILLS[p1],
            'gap':'需核实现有经历是否能证明「'+SKILLS[p1]+'」；尚不能仅凭测评分数认定存在缺口。',
            'recommend':'本学期先完成一次岗位JD拆解和相关专业成果；随后根据进度评估专业实习与校招准备。'}


def _write(c,x,y,text,size=10,color=GRAY):
    c.setFont(PDF_FONT,size);c.setFillColor(color);c.drawString(x,y,str(text))

def _para(c,text,x,y,width=84,sz=10,leading=17):
    # Chinese character-based wrap to avoid long strings. Unicode CID font.
    for paragraph in str(text).split('\n'):
        if not paragraph: y-=10;continue
        for i in range(0,len(paragraph),width):
            _write(c,x,y,paragraph[i:i+width],sz);y-=leading
    return y

def make_pdf(path,student,result,diagnosis=None):
    c=canvas.Canvas(str(path),pagesize=(595,842));c.setTitle('得聘｜职业发展测评解读报告')
    s=result['scores'];summary=student_summary(student,result);N=student.get('name') or '同学'
    content=(diagnosis or {}).get('content') or {}
    def header(page,title):
        c.setFillColor(BLUE);c.rect(0,790,595,52,fill=1,stroke=0)
        _write(c,36,810,'DEPIN CAREER    得聘职业发展测评',13,HexColor('#FFFFFF'))
        _write(c,36,758,title,19,BLUE)
        _write(c,37,32,f'得聘职业测评 · 标准104题 v1.0    /    第 {page} 页',8,GRAY)
        c.setStrokeColor(HexColor('#E4E9F2'));c.line(36,50,559,50)
    header(1,'职业发展测评报告')
    _write(c,37,714,f"学生：{N}    院校：{student.get('school','未填写')}    专业：{student.get('major','未填写')}",11,BLUE)
    _write(c,37,687,f"年级：{student.get('year','未填写')}    职业目标：{student.get('target','未确定') or '未确定'}",10)
    _write(c,37,650,'测评结构',14,BLUE)
    for j,(text,v) in enumerate([('职业兴趣（霍兰德 RIASEC）','30题'),('人格特质（IPIP-50译写）','50题'),('工作价值取向（得聘自编）','24题')]):
        y=612-j*39; c.setFillColor(LIGHT);c.roundRect(36,y-11,523,32,6,fill=1,stroke=0);_write(c,48,y,text,11,BLUE);_write(c,510,y,v,10,BLUE)
    _write(c,37,470,'本次测评概要',14,BLUE)
    y=_para(c,f"兴趣前三项：{' / '.join(DIM_NAMES['RIASEC'][k] for k in summary['top_r'])}（代码：{result['r_code']}）",37,439)
    y=_para(c,f"价值取向前三项：{' / '.join(DIM_NAMES['VALUES'][k] for k in summary['top_v'])}",37,y-8)
    y=_para(c,'建议重点探索：'+summary['primary']+'、'+summary['secondary'],37,y-12)
    _write(c,37,300,'如何阅读这份报告',13,BLUE)
    y=_para(c,'本测评用于职业探索，不诊断心理或精神健康问题，也不能单独推定就业资格或企业录用结果。',37,271)
    y=_para(c,'兴趣反映喜欢做什么；人格反映通常怎样做事；工作价值反映最在意什么。职业选择还要结合专业、课程、项目、城市、能力、岗位资格和个人意愿。',37,y-8)
    c.showPage()
    header(2,'测评维度分布')
    y=711
    for section in ['RIASEC','BIG5','VALUES']:
        _write(c,37,y,{'RIASEC':'职业兴趣 · RIASEC','BIG5':'人格特质 · 五因素','VALUES':'职业价值取向 · 自编量表'}[section],13,BLUE);y-=25
        for dim,label in DIM_NAMES[section].items():
            score=s[section][dim]
            _write(c,40,y,label,10,GRAY);c.setFillColor(HexColor('#EAF0F6'));c.roundRect(145,y-2,298,10,5,fill=1,stroke=0)
            c.setFillColor(HexColor('#3979C2'));c.roundRect(145,y-2,max(3,298*score/100),10,5,fill=1,stroke=0)
            _write(c,473,y,f'{score:.1f}',9,BLUE);y-=23
        y-=16
        if section=='BIG5':
            _write(c,40,y,'注：情绪敏感性高分不代表能力低，也不等同于临床结论。',8,GRAY);y-=25
    c.showPage()
    header(3,'职业方向与下一步建议')
    y=706
    for title,body in [('方向一｜'+summary['primary'],'优先探索该方向的真实岗位、常见工作任务和课程能力要求。'),('方向二｜'+summary['secondary'],'保留第二条探索路径，对比两种职业的工作方式和个人兴趣。'),('需核实的能力证据','；'.join(content.get('gaps') or [summary['gap']])),('本学期行动','；'.join(content.get('next_actions') or [summary['recommend']]))]:
        _write(c,37,y,title,13,BLUE);y=_para(c,body,37,y-26,width=48,sz=10)-31
    _write(c,37,y,'可用于讨论的目标岗位示例',13,BLUE);y-=31
    for x in summary['examples'][:4]: y=_para(c,'· '+x,40,y,width=50)-7
    y-=17
    _para(c,'以上岗位是职业探索示例，不代表当前正在招聘或得聘已经提供该岗位名额。请在顾问会议中结合学生实际背景、就业地点与最新JD核实。',37,y,width=54,sz=9)
    c.save()


def add_text(slide,text,x,y,w,h,size=20,bold=False,color=C_R):
    t=slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h)).text_frame;t.word_wrap=True
    t.clear();p=t.paragraphs[0];p.text=str(text);p.font.size=Pt(size);p.font.bold=bold;p.font.name='Microsoft YaHei';p.font.color.rgb=RGBColor(*color);p.space_after=Pt(8);return t

def add_slide(prs,n,title,desc,points=None,student=None):
    slide=prs.slides.add_slide(prs.slide_layouts[6]); bg=slide.background.fill;bg.solid();bg.fore_color.rgb=RGBColor(248,251,255)
    shape=slide.shapes.add_shape(1,0,0,prs.slide_width,Inches(.13));shape.fill.solid();shape.fill.fore_color.rgb=RGBColor(*C_R);shape.line.fill.background()
    add_text(slide,'DEPIN CAREER  |  得聘职业发展',.7,.38,8,.3,12,False,C_B)
    add_text(slide,title,.7,1.08,11,.75,31,True,C_R)
    add_text(slide,desc,.73,1.98,11,.65,17,False,C_G)
    yy=2.85
    for p in (points or [])[:5]:
        add_text(slide,'• '+p,.86,yy,11,0.7,19,False,C_R);yy+=.75
    add_text(slide,f'299职业规划 · 标准咨询方案     {student or ""}     / {n:02d}',.7,6.96,10,.27,10,False,C_G)
    return slide

def make_pptx(path,student,result,diagnosis=None):
    p=Presentation();p.slide_width=Inches(13.333);p.slide_height=Inches(7.5)
    sm=student_summary(student,result);s=result['scores'];n=student.get('name','同学')
    content=(diagnosis or {}).get('content') or {}
    add_slide(p,1,'职业发展测评与规划建议',f'{n} · {student.get("school","")} · {student.get("major","")}', ['标准职业测评104题','本次30分钟咨询：现状判断、目标职业、差距与行动','本材料是职业探索与沟通依据'],n)
    add_slide(p,2,'你的背景与本次目标','从实际条件出发，而非仅凭测评标签推断', [f'学校 / 专业：{student.get("school","")} / {student.get("major","")}',f'年级：{student.get("year","")}',f'已有经历：{student.get("experience") or "待顾问补充核实"}',f'个人目标：{student.get("target") or "尚未确认"}'],n)
    add_slide(p,3,'兴趣偏好｜霍兰德职业兴趣',f'当前职业兴趣代码：{result["r_code"]}', [f'{DIM_NAMES["RIASEC"][d]} {s["RIASEC"][d]} / 100 — {DESCS["RIASEC"][d]}' for d in sm['top_r']],n)
    add_slide(p,4,'人格与工作价值观','性格特质不等于岗位录用资格', [f'人格：{DIM_NAMES["BIG5"][d]} {s["BIG5"][d]:g}' for d in sorted(s['BIG5'], key=lambda k:-s['BIG5'][k])[:3]]+[f'价值偏好：{DIM_NAMES["VALUES"][d]}' for d in sm['top_v'][:2]],n)
    add_slide(p,5,'两条值得探索的职业路径','先建立方向，再选择经历', [f'优先方向：{content.get("direction_a",sm["primary"])}',f'备选方向：{content.get("direction_b",sm["secondary"])}','比较工作内容、招聘条件、发展路径与个人兴趣','目标岗位应由专业要求、城市及学生意愿共同筛选'],n)
    add_slide(p,6,'目标企业与岗位参照','用具体职位而不是行业名称讨论就业', sm['examples'][:4]+['下一步核对实际岗位JD与申请条件'],n)
    add_slide(p,7,'个人竞争力与能力缺口','重点讨论“有什么证据证明你能做这份工作？”',[f'能力证据：{sm["skills"]}','课程基础、语言能力、实习、项目与作品需逐项核实',*(content.get('gaps') or [sm['gap']])[:2], '缺口结论需与学生核实后再写入最终方案'],n)
    add_slide(p,8,'下一学期行动路线','从可执行的两三项行动开始',content.get('next_actions') or [sm['recommend'],'第1步：确定目标岗位与具体招聘要求','第2步：梳理已有课程、项目与经历','第3步：针对真正的缺口补充项目或专业实践'],n)
    add_slide(p,9,'你的下一次职业决策节点','把诊断结论带进接下来的行动',[f'主要方向：{sm["primary"]}',f'备选方向：{sm["secondary"]}','优先检查：与目标岗位相关的具体能力证据','下一次复盘：根据下学期课程/项目/实习进度重新判断'],n)
    p.save(str(path))


def make_script(path,student,result,diagnosis=None):
    sm=student_summary(student,result);name=student.get('name','同学')
    content=(diagnosis or {}).get('content') or {}
    blocks=[
('P1｜开场与咨询目标｜2分钟',f'{name}你好。今天这半小时，我们不是根据测评结果给你贴一个职业标签，而是一起判断你现在有哪些选择，哪些还需要补充信息，下一学期最值得做什么。我们先核对你的基本情况。'),
('P2｜背景核实｜3分钟',f'我这里看到你的专业是{student.get("major", "未填写")}。你目前最想解决的，是不知道自己能做什么，还是已经有目标但不知道怎么准备？你有没有做过课程项目、校园活动或正式实习？我会记下来，这会影响后面的判断。'),
('P3｜兴趣解读｜4分钟',f'你的兴趣得分前三项是{ "、".join(DIM_NAMES["RIASEC"][d] for d in sm["top_r"])}。这描述的是你倾向于哪类工作活动，不是自动认定你适合哪个职位。你自己有没有在学习或活动中体验过类似任务？'),
('P4｜人格与价值观｜4分钟',f'我们再看工作方式和价值排序。测评显示你较重视{ "、".join(DIM_NAMES["VALUES"][d] for d in sm["top_v"])}。如果稳定、收入、成长或城市这些条件互相冲突，你会优先选哪一项？这个问题比单看量表数字更重要。'),
('P5｜职业方向｜4分钟',f'根据目前的信息，我建议优先探索{sm["primary"]}，保留{sm["secondary"]}作为第二方向。我不是说你只能做这两项，而是这两项比较值得先研究。两条路线你自己更愿意尝试哪一种？'),
('P6｜岗位与招聘要求｜4分钟',f'职业规划必须落到具体岗位。我们来看几种代表性方向：{ "、".join(sm["examples"][:3])}。注意它们是岗位研究示例，我们需要核实具体招聘条件，不能只看公司名字。'),
('P7｜差距诊断｜5分钟',f'接下来最有价值的一步，是把目标岗位要求与你已有的证据逐项对照。当前最需要核实的是：{"；".join(content.get("gaps") or [sm["skills"]])}。你能举一项自己完成过的项目吗？具体承担了哪部分，结果是什么？如果已经有，我们要把它写清楚；如果没有，就把它变成下一步任务。'),
('P8｜行动方案｜2分钟',f'你的近期路径不用设计得特别复杂：{sm["recommend"]}。从项目、课程、岗位条件中优先选择最关键的一项。不要为了凑数量而盲目叠加实习。'),
('P9｜结束与复盘｜2分钟',f'我们今天的结论不是替你决定一生，而是明确目前最值得探索的方向和下一件可以行动的事。你可以自己推进。等完成项目、下一学期进入实习申请窗口，或者目标发生变化时，我们再根据新材料重新评估。')]
    out=['得聘 · 299职业规划顾问逐字稿',f'学生：{name}  学校：{student.get("school","")}  专业：{student.get("major","")}',f'测评版本：{result["version"]}','', '内部材料｜每页需根据学生回答更新判断。禁止将模拟岗位示例当作正在开放的可对接项目。','']
    for t,p in blocks:out.extend([t,p,'【顾问记录】学生回答／已确认事实／未核实事项：____________________',''])
    path.write_text('\n'.join(out),encoding='utf-8')


def generate_bundle(folder,student,result,diagnosis=None):
    folder=Path(folder);folder.mkdir(parents=True,exist_ok=True)
    f={'pdf':folder/'职业发展测评解读.pdf','pptx':folder/'职业规划建议_可编辑.pptx','script':folder/'腾讯会议30分钟逐字稿.txt','json':folder/'测评结果_结构化.json'}
    make_pdf(f['pdf'],student,result,diagnosis);make_pptx(f['pptx'],student,result,diagnosis);make_script(f['script'],student,result,diagnosis)
    f['json'].write_text(json.dumps({'student':{k:v for k,v in student.items() if k not in ('phone','pin','token')},'result':result,'diagnosis':diagnosis},ensure_ascii=False,indent=2),encoding='utf-8')
    return {k:str(v) for k,v in f.items()}
