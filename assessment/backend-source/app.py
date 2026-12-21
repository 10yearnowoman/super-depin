import os, re, json, uuid, time, hmac, secrets, sqlite3, hashlib, logging
from pathlib import Path
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from urllib.parse import quote
from fastapi import FastAPI, Request, HTTPException, Response, BackgroundTasks
from fastapi.responses import HTMLResponse, FileResponse, RedirectResponse, JSONResponse
from pydantic import BaseModel, Field, StrictInt, ConfigDict
from typing import Optional, Dict, Literal
from questions import QS,INDEX,score,SECTION_NAMES,DIM_NAMES
from reports import generate_bundle
from career_report import shared_sections

BASE=Path(__file__).resolve().parent
DATA=Path(os.getenv('DEPIN_DATA_DIR',str(BASE/'app_data'))).resolve()
DATA.mkdir(parents=True,exist_ok=True)
DB=DATA/'assessment.sqlite3';REPORTS=DATA/'reports';REPORTS.mkdir(exist_ok=True)
PUBLIC_ORIGIN=os.getenv('PUBLIC_ORIGIN','http://127.0.0.1:8765').rstrip('/')
SECURE_COOKIE=os.getenv('DEPIN_HTTPS','0')=='1'
ADMIN_USER=os.getenv('DEPIN_ADMIN_USER','admin')
ADMIN_PASSWORD=os.getenv('DEPIN_ADMIN_PASSWORD','')
INTERNAL_API_KEY=os.getenv('DEPIN_INTERNAL_API_KEY','')
ACCESS_CODE_SECRET=os.getenv('DEPIN_ACCESS_CODE_SECRET','').encode('utf-8')
INSTRUMENT_VERSION='depin-standard-104-v1.0'
CONSENT_VERSION='depin-assessment-privacy-v1'
STUDENT_PAGE=BASE.parent/'student-source'/'index.html'
if not ADMIN_PASSWORD: raise RuntimeError('DEPIN_ADMIN_PASSWORD must be configured')
log=logging.getLogger('depin-assessment')
app=FastAPI(title='得聘职业测评系统',docs_url=None,redoc_url=None,openapi_url=None)

@contextmanager
def db():
    c=sqlite3.connect(DB,timeout=20);c.row_factory=sqlite3.Row
    try:
        c.execute('PRAGMA foreign_keys=ON');yield c
        c.commit()
    except Exception:
        c.rollback();raise
    finally:c.close()

def initdb():
    with db() as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.executescript('''
        CREATE TABLE IF NOT EXISTS students (
          id TEXT PRIMARY KEY, order_id TEXT NOT NULL, name TEXT NOT NULL,
          school TEXT, major TEXT, year TEXT, target TEXT, phone TEXT, experience TEXT,
          token TEXT NOT NULL UNIQUE, pin_salt TEXT NOT NULL, pin_hash TEXT NOT NULL,
          expires_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'invited',
          answers TEXT NOT NULL DEFAULT '{}', result TEXT, consent_at INTEGER,
          created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, completed_at INTEGER,
          report_state TEXT DEFAULT 'pending', report_error TEXT
        );
        CREATE TABLE IF NOT EXISTS sessions (
          sid_hash TEXT PRIMARY KEY, typ TEXT NOT NULL, student_id TEXT,
          expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, typ TEXT NOT NULL,
          subject TEXT NOT NULL, created_at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_stu_created ON students(created_at DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_stu_order ON students(order_id);
        CREATE INDEX IF NOT EXISTS idx_attempts ON attempts(typ,subject,created_at);
        CREATE TABLE IF NOT EXISTS assessment_submissions (
          submission_id TEXT PRIMARY KEY, student_id TEXT NOT NULL UNIQUE,
          submission_key TEXT NOT NULL UNIQUE, access_code_digest TEXT NOT NULL UNIQUE,
          profile_json TEXT NOT NULL, result_json TEXT NOT NULL,
          instrument_version TEXT NOT NULL, consent_version TEXT NOT NULL,
          consent_at INTEGER NOT NULL, submitted_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS assessment_answers (
          submission_id TEXT NOT NULL, question_id TEXT NOT NULL,
          answer INTEGER NOT NULL CHECK(answer BETWEEN 1 AND 5),
          PRIMARY KEY(submission_id,question_id),
          FOREIGN KEY(submission_id) REFERENCES assessment_submissions(submission_id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS assessment_access_audit (
          audit_id TEXT PRIMARY KEY, event TEXT NOT NULL,
          submission_id TEXT, occurred_at INTEGER NOT NULL,
          FOREIGN KEY(submission_id) REFERENCES assessment_submissions(submission_id)
        );
        CREATE INDEX IF NOT EXISTS idx_assessment_submitted ON assessment_submissions(submitted_at DESC);
        CREATE INDEX IF NOT EXISTS idx_assessment_audit_time ON assessment_access_audit(occurred_at DESC);
        ''')
initdb()

def now(): return int(time.time())
def pbkdf(pin,salt):return hashlib.pbkdf2_hmac('sha256',pin.encode(),bytes.fromhex(salt),240000).hex()
def digest(v):return hashlib.sha256(v.encode()).hexdigest()
def asdict(row):return dict(row) if row is not None else None

def json_body(v):return JSONResponse(v,headers={'Cache-Control':'no-store'})

def token_row(token):
    if not re.fullmatch(r'[A-Za-z0-9_-]{32,70}',token):raise HTTPException(404,'无效测评链接')
    with db() as c:r=c.execute('SELECT * FROM students WHERE token=?',(token,)).fetchone()
    if not r:raise HTTPException(404,'无效测评链接')
    if now()>r['expires_at'] and r['status']!='completed':raise HTTPException(410,'链接已过期，请联系顾问续期')
    return r

def make_session(typ,student_id=None,secs=28800):
    sid=secrets.token_urlsafe(32)
    with db() as c:c.execute('INSERT INTO sessions VALUES(?,?,?,?,?)',(digest(sid),typ,student_id,now()+secs,now()))
    return sid

def get_session(request,name,typ,student_id=None):
    sid=request.cookies.get(name,'')
    if len(sid)<30:raise HTTPException(401,'请先验证身份')
    with db() as c:r=c.execute('SELECT * FROM sessions WHERE sid_hash=? AND typ=? AND expires_at>?',(digest(sid),typ,now())).fetchone()
    if not r or (student_id and r['student_id']!=student_id):raise HTTPException(401,'身份验证已过期')
    return r

def guard_write(request):
    if request.headers.get('X-Requested-With')!='DEPIN':raise HTTPException(403,'请求未授权')
    origin=request.headers.get('origin')
    if origin and not (origin.startswith(PUBLIC_ORIGIN) or origin=='http://127.0.0.1:8765' or origin=='http://localhost:8765'):
        # Some cloud reverse-proxies pass a different hostname: allow same request Host only, not arbitrary cross-origin.
        host=f"{'https' if SECURE_COOKIE else 'http'}://{request.headers.get('host','')}"
        if origin!=host:raise HTTPException(403,'跨域请求被拒绝')

def rate_limit(typ,subject,limit,window):
    ts=now()
    with db() as c:
        c.execute('DELETE FROM attempts WHERE created_at<?',(ts-86400,))
        count=c.execute('SELECT COUNT(*) AS n FROM attempts WHERE typ=? AND subject=? AND created_at>?',(typ,subject,ts-window)).fetchone()['n']
        if count>=limit:raise HTTPException(429,'尝试次数过多，请稍后再试')
        c.execute('INSERT INTO attempts VALUES(?,?,?,?)',(uuid.uuid4().hex,typ,subject,ts))

def student_auth(request,token):
    r=token_row(token)
    get_session(request,'student_sid','student',r['id'])
    return r

def staff(request):get_session(request,'admin_sid','admin')

def safe_public(row):
    return {k:row[k] for k in ('id','order_id','name','school','major','year','target','experience','status','created_at','updated_at','completed_at','expires_at','report_state','report_error')}

ACCESS_CODE_ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

def make_access_code(submission_id):
    if not ACCESS_CODE_SECRET:raise HTTPException(503,'访问码服务尚未配置')
    seed=hmac.new(ACCESS_CODE_SECRET,b'depin-access-code-v1:'+submission_id.encode('ascii'),hashlib.sha256).digest()
    number=int.from_bytes(seed[:13],'big')>>4
    value=''.join(ACCESS_CODE_ALPHABET[(number>>(5*i))&31] for i in range(19,-1,-1))
    return 'DP-'+'-'.join(value[i:i+4] for i in range(0,20,4))

def access_code_digest(code):
    if not ACCESS_CODE_SECRET:raise HTTPException(503,'访问码服务尚未配置')
    canonical=re.sub(r'[\s-]','',code.upper())
    return hmac.new(ACCESS_CODE_SECRET,b'depin-access-index-v1:'+canonical.encode('ascii'),hashlib.sha256).hexdigest()

def normalized_access_code(value):
    canonical=re.sub(r'[\s-]','',value.upper())
    if not canonical.startswith('DP') or len(canonical)!=22 or any(c not in ACCESS_CODE_ALPHABET for c in canonical[2:]):return None
    return 'DP-'+'-'.join(canonical[2:][i:i+4] for i in range(0,20,4))

def record_assessment_audit(c,event,submission_id=None):
    c.execute('INSERT INTO assessment_access_audit VALUES(?,?,?,?)',(uuid.uuid4().hex,event,submission_id,now()))

def canonical_profile(profile):
    value=profile.model_dump()
    for key,text in value.items():value[key]=text.strip()
    for key in ('name','school','major','grade'):
        if not value[key]:raise HTTPException(422,'请完整填写姓名、学校、专业和年级')
    return value

def stored_answers(c,submission_id):
    return {r['question_id']:r['answer'] for r in c.execute('SELECT question_id,answer FROM assessment_answers WHERE submission_id=?',(submission_id,)).fetchall()}

def same_submission(c,row,profile_json,answers,version):
    return (row['profile_json']==profile_json and row['instrument_version']==version and stored_answers(c,row['submission_id'])==answers)

def submit_receipt(submission_id,submitted_at):
    return json_body({'access_code':make_access_code(submission_id),'submitted_at':submitted_at})

def require_internal_api_key(request):
    if not INTERNAL_API_KEY:raise HTTPException(503,'内部查询服务尚未配置')
    supplied=request.headers.get('X-Internal-API-Key','')
    if not hmac.compare_digest(supplied,INTERNAL_API_KEY):
        subject=request.client.host if request.client else 'unknown'
        rate_limit('assessment-resolve-auth',subject,20,60)
        raise HTTPException(401,'需要内部员工服务授权')

@app.middleware('http')
async def protection(request:Request,call_next):
    try:r=await call_next(request)
    except Exception:
        log.exception('unexpected error');return JSONResponse({'detail':'服务器暂时繁忙，请稍后重试'},status_code=500)
    csp="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    nonce=getattr(request.state,'csp_nonce',None)
    if nonce:
        csp=csp.replace("script-src 'self';",f"script-src 'self' 'nonce-{nonce}';")
        csp=csp.replace("style-src 'self';",f"style-src 'self' 'nonce-{nonce}'; style-src-attr 'unsafe-inline';")
    for k,v in [('X-Content-Type-Options','nosniff'),('Referrer-Policy','no-referrer'),('X-Frame-Options','DENY'),('Cache-Control','no-store'),('Permissions-Policy','camera=(),microphone=(),geolocation=()'),('Content-Security-Policy',csp)]:r.headers[k]=v
    if SECURE_COOKIE:r.headers['Strict-Transport-Security']='max-age=31536000; includeSubDomains'
    return r

@app.on_event('startup')
def recover_jobs():
    import threading
    with db() as c:
        ids=[r['id'] for r in c.execute("SELECT id FROM students WHERE status='completed' AND report_state='queued'").fetchall()]
    for sid in ids:
        threading.Thread(target=make_reports_for,args=(sid,),daemon=True).start()

@app.get('/healthz')
def health():
    with db() as c:c.execute('SELECT 1').fetchone()
    return {'ok':True,'service':'depin-299-assessment','time':now()}

@app.get('/')
def homepage():return RedirectResponse('/staff')

@app.get('/staff/login',response_class=HTMLResponse)
def admin_login():return (BASE/'static'/'login.html').read_text(encoding='utf-8')

@app.get('/staff',response_class=HTMLResponse)
def dashboard(request:Request):
    try:staff(request)
    except HTTPException:return RedirectResponse('/staff/login')
    return (BASE/'static'/'staff.html').read_text(encoding='utf-8')

@app.get('/assessment',response_class=HTMLResponse)
def student_assessment(request:Request):
    if not STUDENT_PAGE.is_file():raise HTTPException(503,'学生测评页面未构建')
    nonce=secrets.token_urlsafe(18)
    page=STUDENT_PAGE.read_text(encoding='utf-8')
    page=re.sub(r'<(script|style)(?=[\s>])',lambda match:f'<{match.group(1)} nonce="{nonce}"',page)
    request.state.csp_nonce=nonce
    return HTMLResponse(page)

@app.get('/assets/{file}')
def assets(file:str):
    if file not in ('app.css','student.js','staff.js','login.js'):raise HTTPException(404)
    return FileResponse(BASE/'static'/file,media_type='text/css' if file.endswith('.css') else 'application/javascript')

class AssessmentProfile(BaseModel):
    model_config=ConfigDict(extra='forbid')
    name:str=Field(min_length=1,max_length=40)
    school:str=Field(min_length=1,max_length=100)
    major:str=Field(min_length=1,max_length=100)
    grade:str=Field(min_length=1,max_length=40)
    city:str=Field(default='',max_length=100)
    direction:str=Field(default='',max_length=200)
    experience:str=Field(default='',max_length=1200)
    question:str=Field(default='',max_length=1000)

class AssessmentSubmission(BaseModel):
    model_config=ConfigDict(extra='forbid')
    submission_key:str=Field(min_length=36,max_length=36,pattern=r'^[0-9a-fA-F-]{36}$')
    instrument_version:Literal['depin-standard-104-v1.0']
    profile:AssessmentProfile
    answers:Dict[str,StrictInt]
    consent:bool

class AssessmentResolve(BaseModel):
    model_config=ConfigDict(extra='forbid')
    access_code:str=Field(max_length=128)

@app.post('/api/assessment/submit')
def submit_assessment(request:Request,body:AssessmentSubmission):
    guard_write(request)
    subject=request.client.host if request.client else 'unknown'
    rate_limit('assessment-submit',subject,20,60)
    if not body.consent:raise HTTPException(400,'请先阅读并同意测评数据使用说明')
    if not ACCESS_CODE_SECRET:raise HTTPException(503,'访问码服务尚未配置')
    profile=canonical_profile(body.profile)
    answers=dict(body.answers)
    try:result=score(answers)
    except ValueError as e:raise HTTPException(422,str(e))
    profile_json=json.dumps(profile,ensure_ascii=False,sort_keys=True,separators=(',',':'))
    try:submission_key=str(uuid.UUID(body.submission_key))
    except ValueError:raise HTTPException(422,'提交编号无效')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        existing=c.execute('SELECT * FROM assessment_submissions WHERE submission_key=?',(submission_key,)).fetchone()
        if existing:
            if not same_submission(c,existing,profile_json,answers,body.instrument_version):raise HTTPException(409,'此提交编号已用于另一份答卷，请重新开始')
            code=make_access_code(existing['submission_id'])
            if not hmac.compare_digest(access_code_digest(code),existing['access_code_digest']):raise HTTPException(503,'访问码密钥与已有记录不匹配')
            record_assessment_audit(c,'submit_retry',existing['submission_id'])
            receipt_id=existing['submission_id'];submitted_at=existing['submitted_at']
        else:
            for _ in range(5):
                receipt_id=uuid.uuid4().hex
                code=make_access_code(receipt_id)
                code_digest=access_code_digest(code)
                if not c.execute('SELECT 1 FROM assessment_submissions WHERE access_code_digest=?',(code_digest,)).fetchone():break
            else:raise HTTPException(503,'访问码生成冲突，请重试')
            student_id='STU-'+uuid.uuid4().hex.upper()
            submitted_at=now()
            c.execute('INSERT INTO assessment_submissions VALUES(?,?,?,?,?,?,?,?,?,?)',(
                receipt_id,student_id,submission_key,code_digest,profile_json,
                json.dumps(result,ensure_ascii=False,separators=(',',':')),
                body.instrument_version,CONSENT_VERSION,submitted_at,submitted_at))
            c.executemany('INSERT INTO assessment_answers VALUES(?,?,?)',[
                (receipt_id,qid,answers[qid]) for qid in INDEX])
            record_assessment_audit(c,'submitted',receipt_id)
    return submit_receipt(receipt_id,submitted_at)

@app.post('/api/internal/assessment/resolve')
def resolve_assessment(request:Request,body:AssessmentResolve):
    require_internal_api_key(request)
    subject=request.client.host if request.client else 'unknown'
    rate_limit('assessment-resolve',subject,30,60)
    if not ACCESS_CODE_SECRET:raise HTTPException(503,'访问码服务尚未配置')
    code=normalized_access_code(body.access_code)
    digest_value=access_code_digest(code or '')
    with db() as c:
        row=c.execute('SELECT * FROM assessment_submissions WHERE access_code_digest=?',(digest_value,)).fetchone()
        if row:
            answers=stored_answers(c,row['submission_id'])
            if len(answers)!=len(INDEX):raise HTTPException(500,'测评答案记录不完整')
            record_assessment_audit(c,'resolved',row['submission_id'])
            profile=json.loads(row['profile_json']);result=json.loads(row['result_json'])
            resolved={'submission_id':row['submission_id'],'student_id':row['student_id'],
                      'profile':profile,'instrument_version':row['instrument_version'],
                      'consent_version':row['consent_version'],'consent_at':row['consent_at'],
                      'submitted_at':row['submitted_at'],'answers':answers,
                      'result':result,'career_report':shared_sections(profile,result)}
        else:
            record_assessment_audit(c,'resolve_not_found')
            resolved=None
    if resolved is None:raise HTTPException(404,'访问码无效或不存在')
    return json_body(resolved)

class Login(BaseModel):
    username:str
    password:str

@app.post('/api/staff/login')
def login(request:Request,body:Login):
    guard_write(request)
    rate_limit('staff',request.client.host if request.client else 'unknown',8,900)
    if not (hmac.compare_digest(body.username,ADMIN_USER) and hmac.compare_digest(body.password,ADMIN_PASSWORD)):
        raise HTTPException(401,'账号或密码错误')
    sid=make_session('admin',secs=28800)
    r=json_body({'ok':True});r.set_cookie('admin_sid',sid,max_age=28800,httponly=True,samesite='lax',secure=SECURE_COOKIE)
    return r

@app.post('/api/staff/logout')
def logout(request:Request):
    staff(request);guard_write(request)
    with db() as c:c.execute('DELETE FROM sessions WHERE sid_hash=?',(digest(request.cookies.get('admin_sid','')),))
    r=json_body({'ok':True});r.delete_cookie('admin_sid');return r

class StudentCreate(BaseModel):
    name:str=Field(min_length=1,max_length=40)
    school:str=Field(default='',max_length=100)
    major:str=Field(default='',max_length=100)
    year:str=Field(default='',max_length=40)
    target:str=Field(default='',max_length=300)
    phone:str=Field(default='',max_length=25)
    experience:str=Field(default='',max_length=600)
    order_id:str=Field(default='',max_length=80)

@app.get('/api/staff/students')
def list_students(request:Request,search:str='',limit:int=100):
    staff(request)
    with db() as c:
        if search:
            like='%'+search[:60]+'%';rows=c.execute('SELECT * FROM students WHERE name LIKE ? OR school LIKE ? OR major LIKE ? OR order_id LIKE ? ORDER BY created_at DESC LIMIT ?', (like,like,like,like,min(max(limit,1),500))).fetchall()
        else:rows=c.execute('SELECT * FROM students ORDER BY created_at DESC LIMIT ?',(min(max(limit,1),500),)).fetchall()
        count=c.execute('SELECT count(*) AS n FROM students').fetchone()['n']
    return json_body({'total':count,'students':[safe_public(r) for r in rows]})

@app.post('/api/staff/students')
def create_student(request:Request,body:StudentCreate):
    staff(request);guard_write(request)
    sid='DP-'+datetime.now().strftime('%y%m%d')+'-'+secrets.token_hex(3).upper()
    order=body.order_id or '299-'+secrets.token_hex(4).upper()
    tok=secrets.token_urlsafe(32);pin=f'{secrets.randbelow(1000000):06d}'
    salt=os.urandom(16).hex();ts=now()
    with db() as c:c.execute('INSERT INTO students(id,order_id,name,school,major,year,target,phone,experience,token,pin_salt,pin_hash,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      (sid,order,body.name,body.school,body.major,body.year,body.target,body.phone,body.experience,tok,salt,pbkdf(pin,salt),ts+7*86400,ts,ts))
    return json_body({'student_id':sid,'order_id':order,'url':PUBLIC_ORIGIN+'/a/'+tok,'pin':pin,'expires_at':ts+7*86400})

@app.get('/api/staff/students/{sid}')
def staff_student(request:Request,sid:str):
    staff(request)
    with db() as c:r=c.execute('SELECT * FROM students WHERE id=?',(sid,)).fetchone()
    if not r:raise HTTPException(404)
    out=safe_public(r);out['link']=PUBLIC_ORIGIN+'/a/'+r['token'];out['answers_count']=len(json.loads(r['answers']));out['result']=json.loads(r['result']) if r['result'] else None
    return json_body(out)

@app.post('/api/staff/students/{sid}/refresh-link')
def refresh_link(request:Request,sid:str):
    staff(request);guard_write(request)
    tok=secrets.token_urlsafe(32);pin=f'{secrets.randbelow(1000000):06d}';salt=os.urandom(16).hex();exp=now()+7*86400
    with db() as c:
        r=c.execute('SELECT id FROM students WHERE id=?',(sid,)).fetchone()
        if not r:raise HTTPException(404)
        c.execute('UPDATE students SET token=?,pin_salt=?,pin_hash=?,expires_at=?,updated_at=? WHERE id=?',(tok,salt,pbkdf(pin,salt),exp,now(),sid))
        c.execute("DELETE FROM sessions WHERE typ='student' AND student_id=?",(sid,))
    return json_body({'url':PUBLIC_ORIGIN+'/a/'+tok,'pin':pin,'expires_at':exp})

@app.get('/a/{token}',response_class=HTMLResponse)
def student_home(token:str):
    token_row(token)
    # no tokens inserted into HTML; JavaScript reads path, request stays same origin
    return (BASE/'static'/'student.html').read_text(encoding='utf-8')

@app.get('/api/a/{token}/intro')
def student_intro(request:Request,token:str):
    r=token_row(token)
    try:get_session(request,'student_sid','student',r['id']);verified=True
    except HTTPException:verified=False
    return json_body({'name':r['name'][:1]+'同学','school':r['school'],'major':r['major'],'year':r['year'],'status':r['status'],'verified':verified,'expires_at':r['expires_at'],'questions_total':104,'finished':r['status']=='completed','report_state':r['report_state']})

class PinBody(BaseModel):pin:str=Field(pattern=r'^\d{6}$');consent:bool
@app.post('/api/a/{token}/verify')
def verify_student(request:Request,token:str,body:PinBody):
    guard_write(request);r=token_row(token)
    rate_limit('pin',r['id'],6,900)
    if not body.consent:raise HTTPException(400,'请先阅读并同意测评数据使用说明')
    if not hmac.compare_digest(pbkdf(body.pin,r['pin_salt']),r['pin_hash']):raise HTTPException(401,'验证码错误，请联系顾问核实')
    sid=make_session('student',r['id'],secs=72*3600)
    with db() as c:c.execute('UPDATE students SET consent_at=COALESCE(consent_at,?),updated_at=? WHERE id=?',(now(),now(),r['id']))
    res=json_body({'ok':True});res.set_cookie('student_sid',sid,max_age=72*3600,httponly=True,samesite='lax',secure=SECURE_COOKIE)
    return res

@app.get('/api/a/{token}/questions')
def questions(request:Request,token:str):
    r=student_auth(request,token)
    return json_body({'version':'depin-standard-104-v1.0','sections':SECTION_NAMES,'questions':[{k:q[k] for k in ('id','section','text')} for q in QS],
                      'answers':json.loads(r['answers']),'finished':r['status']=='completed','report_state':r['report_state']})

class Progress(BaseModel):answers:Dict[str,int]
@app.put('/api/a/{token}/progress')
def save_progress(request:Request,token:str,body:Progress):
    guard_write(request);r=student_auth(request,token)
    if r['status']=='completed':raise HTTPException(409,'测评已提交，不能修改')
    for k,v in body.answers.items():
        if k not in INDEX or isinstance(v,bool) or v not in (1,2,3,4,5):raise HTTPException(422,'题号或答案无效')
    # Full snapshot per autosave; web app serializes requests and deduplicates changes.
    with db() as c:c.execute('UPDATE students SET answers=?,status=?,updated_at=? WHERE id=?',(json.dumps(body.answers), 'in_progress',now(),r['id']))
    return json_body({'ok':True,'saved':len(body.answers),'saved_at':now()})

@app.post('/api/a/{token}/submit')
def submit(request:Request,token:str,bgt:BackgroundTasks):
    guard_write(request);r=student_auth(request,token)
    if r['status']=='completed':return json_body({'ok':True,'already_completed':True,'report_state':r['report_state']})
    answers=json.loads(r['answers'])
    try:result=score(answers)
    except ValueError as e:raise HTTPException(422,str(e))
    with db() as c:
        c.execute("UPDATE students SET result=?,status='completed',completed_at=?,updated_at=?,report_state='queued',report_error=NULL WHERE id=?",(json.dumps(result,ensure_ascii=False),now(),now(),r['id']))
    bgt.add_task(make_reports_for,sid=r['id'])
    return json_body({'ok':True,'report_state':'queued'})


def make_reports_for(sid):
    try:
        with db() as c:r=c.execute('SELECT * FROM students WHERE id=?',(sid,)).fetchone()
        if not r or r['status']!='completed':return
        folder=REPORTS/sid
        result=json.loads(r['result'])
        generate_bundle(folder,asdict(r),result,shared_sections(asdict(r),result))
        with db() as c:c.execute("UPDATE students SET report_state='ready',report_error=NULL,updated_at=? WHERE id=?",(now(),sid))
    except Exception as e:
        log.exception('report failed for %s',sid)
        with db() as c:c.execute("UPDATE students SET report_state='error',report_error=?,updated_at=? WHERE id=?",(str(e)[:180],now(),sid))

@app.post('/api/staff/students/{sid}/report-regenerate')
def regenerate(request:Request,sid:str,bgt:BackgroundTasks):
    staff(request);guard_write(request)
    with db() as c:
        r=c.execute('SELECT * FROM students WHERE id=?',(sid,)).fetchone()
        if not r or r['status']!='completed':raise HTTPException(404,'测评尚未完成')
        c.execute("UPDATE students SET report_state='queued' WHERE id=?",(sid,))
    bgt.add_task(make_reports_for,sid=sid)
    return json_body({'queued':True})

FILES={'pdf':'职业发展测评解读.pdf','pptx':'职业规划建议_可编辑.pptx','script':'腾讯会议30分钟逐字稿.txt','json':'测评结果_结构化.json'}
@app.get('/api/staff/students/{sid}/files/{kind}')
def staff_download(request:Request,sid:str,kind:str):
    staff(request)
    if kind not in FILES:raise HTTPException(404)
    with db() as c:r=c.execute('SELECT id,report_state FROM students WHERE id=?',(sid,)).fetchone()
    if not r or r['report_state']!='ready':raise HTTPException(404,'报告未生成')
    path=REPORTS/sid/FILES[kind]
    if not path.is_file():raise HTTPException(404)
    return FileResponse(path,filename=FILES[kind],media_type='application/octet-stream')

@app.get('/api/a/{token}/report')
def student_pdf(request:Request,token:str):
    r=student_auth(request,token)
    if r['report_state']!='ready':raise HTTPException(404,'报告未准备好')
    return FileResponse(REPORTS/r['id']/FILES['pdf'], filename=FILES['pdf'],media_type='application/pdf')

@app.get('/api/staff/export.csv')
def export(request:Request):
    staff(request)
    import csv,io
    with db() as c:rows=c.execute('SELECT * FROM students ORDER BY created_at DESC').fetchall()
    b=io.StringIO();w=csv.writer(b);w.writerow(['学生ID','订单号','姓名','学校','专业','年级','职业目标','状态','测评完成时间','报告状态','RIASEC代码'])
    for r in rows:
        res=json.loads(r['result']) if r['result'] else None
        w.writerow([r['id'],r['order_id'],r['name'],r['school'],r['major'],r['year'],r['target'],r['status'],datetime.fromtimestamp(r['completed_at']).isoformat() if r['completed_at'] else '',r['report_state'],res['r_code'] if res else ''])
    return Response('\ufeff'+b.getvalue(),media_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="depin-students.csv"'})
