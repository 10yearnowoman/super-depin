"""Optional, provider-neutral internal-agent adapter.
With no DEPIN_AGENT_URL/KEY, falls back to deterministic vocational analysis.
Never sends per-item test answers or phone number to external model endpoints.
"""
import os,json,logging,urllib.request,urllib.parse,re
from reports import student_summary
from questions import DIM_NAMES
log=logging.getLogger(__name__)
REQUIRED={'direction_a','direction_b','why','jd_requirements','evidence','gaps','next_actions','consultant_notes'}


def fallback(student,result):
    s=student_summary(student,result)
    return {'direction_a':s['primary'],'direction_b':s['secondary'],
        'why':'兴趣、职业价值倾向与学生专业背景共同支持先探索这两类岗位；是否适合还要结合实际课程、项目和学生意愿讨论。',
        'jd_requirements':['专业基础与招聘资格','岗位实际操作能力','能够证明能力的项目/实习成果'],
        'evidence':['专业：'+(student.get('major') or '尚未填报'),'已知经历：'+(student.get('experience') or '尚未提供')],
        'gaps':['缺少已核验的岗位JD对照结果','需进一步确认现有技能和实际项目经历'],
        'next_actions':['选取两条目标方向，分别拆解一则有效招聘JD','整理现有课程、项目与实习证据','本学期完成一个与目标岗位相关、可展示的具体成果'],
        'consultant_notes':['询问学生对稳定性、发展空间和城市的排序','核实已有经历，不能根据没有填写就断言没有能力','明确咨询后一个可执行的阶段目标']}


def create_diagnosis(student,result,jd_text=''):
    base=fallback(student,result)
    url=os.getenv('DEPIN_AGENT_URL','').strip();key=os.getenv('DEPIN_AGENT_KEY','').strip();model=os.getenv('DEPIN_AGENT_MODEL','').strip()
    if not (url and key and model):return {'mode':'deterministic','content':base}
    host=urllib.parse.urlsplit(url)
    if host.scheme!='https' or not host.netloc:
        log.warning('Agent URL not HTTPS, using fallback');return {'mode':'deterministic','content':base}
    clean={'school':student.get('school',''),'major':student.get('major',''),'year':student.get('year',''),
           'target':student.get('target',''),'experience':student.get('experience',''),'scores':result['scores'],
           'interest_code':result['r_code'],'value_priorities':[DIM_NAMES['VALUES'][x] for x in result['top_values']],
           'job_description':jd_text[:6000]}
    prompt=('你是北京得聘社职业规划顾问的内部分析Agent。依据给出的学校、专业、年级、经历、职业目标、三组测评维度和岗位JD，'
            '给出有证据边界的诊断建议。不能虚构学生经历、岗位门槛、企业招聘状态或录用概率。'
            '没有JD或学生经历时明确列为待核实。将个人兴趣与真实招聘条件分开。不要推荐付费服务。'
            '仅输出JSON对象，必须含8个字段：direction_a和direction_b两个字符串；why字符串；'
            'jd_requirements、evidence、gaps、next_actions、consultant_notes分别为长度3—5的短字符串数组。')
    payload={'model':model,'temperature':0.25,'max_tokens':1150,'messages':[{'role':'system','content':prompt},{'role':'user','content':json.dumps(clean,ensure_ascii=False)}]}
    request=urllib.request.Request(url,data=json.dumps(payload,ensure_ascii=False).encode('utf-8'),headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'},method='POST')
    try:
        with urllib.request.urlopen(request,timeout=35) as r: raw=json.loads(r.read(300000).decode('utf-8'))
        text=raw['choices'][0]['message']['content'].strip()
        text=re.sub(r'^```(?:json)?\s*|\s*```$','',text)
        data=json.loads(text)
        if not isinstance(data,dict) or REQUIRED-set(data):raise ValueError('Missing diagnosis fields')
        for k in REQUIRED:
            if isinstance(base[k],list):
                if not isinstance(data[k],list):raise ValueError('Bad list')
                data[k]=[str(v)[:260] for v in data[k][:6]]
            else:data[k]=str(data[k])[:600]
        return {'mode':'llm','content':data}
    except Exception:
        log.exception('Agent request failed; defaulting to deterministic diagnosis')
        return {'mode':'deterministic','content':base}
