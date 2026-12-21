import { useRef, useEffect, useMemo, useState, type FormEvent } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { ArrowLeft, ArrowRight, Check, ChevronRight, Download, FolderOpen, KeyRound, Search, Save, Sparkles, X } from 'lucide-react'
import { exportFile, slidePages, type ExportKind } from './delivery-exports'
import questionBank from '../assessment/student-source/questions.server.json'
import { buildAssessmentReport, type AssessmentReport } from '../shared/assessment/report-model.mjs'
import ReportView from './assessment-report/ReportView'
import { downloadAssessmentPdf } from './assessment-report/export-pdf'
import type { Presentation } from '../shared/assessment/presentation.mjs'
import { PresentationView } from './presentation/PresentationView'
import { labelsFor } from './presentation/layout'

export type AssessmentCareerContext = {
  basicSituation: string
  resumeText: string
  goal: string
  concern: string
  focus: string
  school: string
  major: string
  grade: string
  city: string
  direction: string
  experience: string
  question: string
  scores: Record<string, Record<string, number>>
}

type AssessmentRecord = {
  profile: {
    name: string
    school: string
    major: string
    grade: string
    city?: string
    direction?: string
    experience?: string
    question?: string
  }
  instrument_version: string
  consent_version?: string
  consent_at?: number | null
  submitted_at: number
  answers: Record<string, number>
  integrity?: { answers_complete: boolean; score_dimensions: number; version_matches: boolean }
  result: {
    version: string
    scores: Record<string, Record<string, number>>
    r_code: string
    top_values: string[]
  }
  career_report?: {
    version: string
    source: string
    sections: Array<{ id: string; title: string; body: string }>
    slides?: Array<{title:string;body:string}>
  }
}

const sectionLabels: Record<string, string> = {
  RIASEC: '职业兴趣 · 霍兰德 RIASEC',
  BIG5: '人格特质 · 大五人格',
  VALUES: '工作价值取向',
}

const dimensionLabels: Record<string, Record<string, string>> = {
  RIASEC: { R: '现实型', I: '研究型', A: '艺术型', S: '社会型', E: '企业型', C: '常规型' },
  BIG5: { E: '外向性', A: '宜人性', C: '尽责性', N: '情绪敏感性', O: '开放性' },
  VALUES: { TF: '专业技术', GM: '综合管理', AU: '自主独立', SE: '安全稳定', EC: '创业创造', SV: '社会服务', CH: '追求挑战', LS: '生活平衡' },
}

export function buildCareerContext(record: AssessmentRecord): AssessmentCareerContext {
  const profile = record.profile
  const basicSituation = [
    `学校：${profile.school}`,
    `专业：${profile.major}`,
    `年级：${profile.grade}`,
    profile.city && `城市（学生填写）：${profile.city}`,
    profile.direction && `意向方向（学生填写）：${profile.direction}`,
    profile.experience && `经历：${profile.experience}`,
  ].filter(Boolean).join('\n')
  const scoreSummary = Object.entries(record.result.scores).map(([section, dimensions]) =>
    `${sectionLabels[section] || section}：${Object.entries(dimensions).map(([key, value]) => `${dimensionLabels[section]?.[key] || key} ${value}`).join('、')}`,
  ).join('\n')
  return {
    basicSituation,
    resumeText: '',
    goal: profile.direction ? `学生自述的意向方向：${profile.direction}` : '',
    concern: profile.question || '',
    focus: scoreSummary,
    school: profile.school,
    major: profile.major,
    grade: profile.grade,
    city: profile.city || '',
    direction: profile.direction || '',
    experience: profile.experience || '',
    question: profile.question || '',
    scores: record.result.scores,
  }
}

function displayDate(timestamp: number) {
  if (!Number.isFinite(timestamp)) return '—'
  return new Date(timestamp * 1000).toLocaleString('zh-CN')
}

export function assessmentResolveErrorMessage(status: number, rawCode: unknown): string {
  const code = typeof rawCode === 'string' && /^[a-z0-9_]{1,80}$/i.test(rawCode) ? rawCode : 'unknown_error'
  const messages: Record<string, string> = {
    agent_session_required: '得聘Agent访问会话已失效，请重新验证Agent访问码。',
    agent_access_code_not_configured: '得聘Agent访问码尚未配置，请联系管理员。',
    agent_access_rate_limit_schema_missing: '登录限流表尚未建立（database/004_agent_access_attempts.sql）。访问码尚未被判定为错误。',
    agent_access_rate_limit_unavailable: '访问限流暂时不可用。若提示访问码已核对，请稍后重试，不要更换访问码。',
    assessment_schema_missing: '测评数据表尚未建立（database/003_assessment.sql）。访问码尚未被判定为错误。',
    origin_not_allowed: '请求来源校验失败，请从得聘Agent工作台重新打开。',
    assessment_not_found: '当前Cloudflare测试环境未找到这条记录。请检查访问码是否由当前Preview测试环境签发；本地FastAPI数据库与Cloudflare Preview数据库不互通。',
    assessment_proxy_not_configured: '本地测评解析尚未启用；请在服务端配置测评后端地址和内部密钥。',
    local_access_required: '测评档案仅允许从本机得聘Agent工作台查询。',
    assessment_invalid_response: '测评服务返回的数据不完整或版本异常，请联系管理员核查。',
    assessment_service_unavailable: '测评解析服务异常，暂时无法查询。请稍后重试。',
    assessment_record_unavailable: '已找到记录，但当前加密配置无法读取档案。请联系管理员核对Preview配置；不要重签访问码。',
    assessment_record_incomplete: '记录数据不完整或版本异常，暂未展示档案。请联系管理员核查。',
    assessment_configuration_mismatch: '访问码签发配置与当前Preview不一致。请确认同一测试环境；不要重置密钥。',
    assessment_rate_limited: '查询频率过高，请稍后再试。',
    invalid_access_code: '访问码格式错误。请检查DP前缀和字符；复制内容中的常见连接号、空格和零宽字符会自动兼容。',
    local_demo_only: '本地虚构演示账号不能查询真实测评。',
  }
  return `${messages[code] || '测评档案查询未完成，请检查访问码或联系管理员。'}（HTTP ${status} · ${code}）`
}

type Profile = AssessmentRecord['profile']
export type Draft = {
  profile:Profile; duration:'25'|'30'; notes:string; script:string; mode?:string
  sections:Array<{id:string; title:string; body:string}>; approved:boolean; source:string
  slides?:Array<{title:string;body:string}>
  presentation?:Presentation
  coach?:string
  pending?: "roles"|"paths"
  replies?:string[]
  legacy?:boolean
}
type Prep = {
  subject:string; code?:string; field?:string; stage:string; examples:string[]; routes:string[]; tradeoff:string
  roles:Array<{title:string;incident:string;work:string;cost:string;growth:string;day?:string;hiring?:string;entry?:string;risk?:string;ask?:string;sample?:string}>
  questions?:Array<{question:string;reply:string}>
  links:Array<{label:string;url:string}>
}
type FileState = {prep:Prep; id:string; revision:number; record:AssessmentRecord; draft:Draft; versions:Array<{revision:number; published_at:number}>}
type Row = Profile & {id:string; updated:number; approved:boolean; generated:boolean}
const labels:Record<keyof Profile,string> = {name:'姓名',school:'学校',major:'专业',grade:'年级',city:'意向城市',direction:'职业方向',experience:'项目与实习经历',question:'当前困惑'}
const panels = ['学生资料','测评结果','规划报告','演示文稿','咨询逐字稿','老师备课'] as const
const errors:Record<string,string> = {
  delivery_schema_missing:'档案库尚未初始化，请联系管理员。',
  assessment_not_found:'没有找到这份测评，请核对学生访问码。',
  invalid_access_code:'请检查学生访问码的格式。',
  agent_session_required:'请重新登录后继续。',
  revision_conflict:'其他窗口已保存新版本。请先保留修改，再重新打开这份档案。',
  timeout:'本段生成超时，已完成的内容已保留。',
  invalid_response:'模型返回的文件不完整，请重新生成。',
  rate_limited:'模型请求较多，请稍后重试。',
  insufficient_balance:'模型账户余额不足。',
  invalid_api_key:'请联系管理员更新模型密钥。',
  service_busy:'模型正在忙，请稍后重试。',
  network_error:'模型暂时连不上，请稍后重试。',
  upstream_error:'模型暂时不可用，请稍后重试。',
  invalid_request:'请检查必填信息或文本长度。',
  assessment_rate_limited:'查询较多，请稍后再试。',
}

function ScoreView({record,report,download,pdfBusy}:{record:AssessmentRecord;report:AssessmentReport|null;download:()=>Promise<void>;pdfBusy:boolean}) {
  return <>
    <div className="ar-download-row"><button disabled={!report||pdfBusy} onClick={()=>void download()}><Download size={15}/>{pdfBusy?'正在生成 PDF…':'下载测评报告 PDF'}</button></div>
    {report ? <ReportView report={report}/> : <p role="alert">这份测评暂时无法生成新版报告。</p>}
    <details><summary>原始答卷 · 104 题</summary>
      {questionBank.questions.map(q=><div className="answer" key={q.id}><span>{q.text}</span><b>{record.answers[q.id]}</b></div>)}
    </details>
  </>
}

type CurrentReportDownload = { available:boolean; busy:boolean; download:()=>Promise<void> }
function Downloads({draft,fail,currentReport}:{draft:Draft;fail:(message:string)=>void;currentReport?:CurrentReportDownload}) {
  const [busy,setBusy] = useState(false)
  async function download(kind:ExportKind) {
    if(kind==='PDF' && currentReport){await currentReport.download();return}
    setBusy(true)
    try { await exportFile(draft,kind) }
    catch { fail('下载失败，请重试。') }
    finally { setBusy(false) }
  }
  return <div className="row">{(['PDF','PPTX','TXT'] as const).filter(kind=>kind!=='TXT' || draft.script).map(kind=>
    <button key={kind} disabled={busy||(kind==='PDF'&&!!currentReport&&(!currentReport.available||currentReport.busy))} onClick={()=>void download(kind)}><Download size={15}/>{kind==='PDF'&&currentReport?(currentReport.busy?'正在生成 PDF…':'测评 PDF'):kind}</button>)}</div>
}

export default function CareerDeliveryPanel({setEditing,onExpire,active}:{
  setEditing:(editing:boolean)=>void; onExpire:()=>void; active:boolean
}) {
  const [rows,setRows] = useState<Row[]>([])
  const [search,setSearch] = useState('')
  const [code,setCode] = useState('')
  const [file,setFile] = useState<FileState|null>(null)
  const [panel,setPanel] = useState<string>(panels[0])
  const [dirty,setDirty] = useState(false)
  const [stale,setStale] = useState(false)
  const [busy,setBusy] = useState('')
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const [past,setPast] = useState<{revision:number; draft:Draft}|null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [answer,setAnswer] = useState('')
  const [slide,setSlide] = useState(0)
  const draft = file?.draft
  const record = file?.record
  const report = useMemo(()=>{
    if(!record)return null
    try{return buildAssessmentReport(record)}catch{return null}
  },[record])
  const [pdfBusy,setPdfBusy] = useState(false)
  const pdfLock = useRef(false)
  async function downloadReport(){
    if(!report||pdfLock.current)return
    pdfLock.current=true;setPdfBusy(true)
    try{await downloadAssessmentPdf(report)}
    catch(error){setError(error instanceof Error&&error.message==='assessment_pdf_unsupported_character'?'测评报告包含当前字体不支持的字符，请联系老师处理。':'测评报告下载失败，请重试。')}
    finally{pdfLock.current=false;setPdfBusy(false)}
  }
  const approved = !!draft?.approved && !dirty
  const pages = draft && panel === panels[3] ? slidePages(draft) : []
  const visualPages = draft?.presentation?.pages
  useEffect(()=>{
    setEditing(dirty || !!busy)
    if (!dirty && !busy) return
    function prevent(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue=true }
    window.addEventListener('beforeunload',prevent)
    return ()=>window.removeEventListener('beforeunload',prevent)
  },[dirty,busy,setEditing])

  async function request<T>(payload:Record<string,unknown>):Promise<T> {
    const response = await fetch('/api/delivery',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),cache:'no-store'})
    const data = await response.json()
    if(response.status===401) onExpire()
    if(!response.ok) throw new Error(errors[data.error] || (/[一-龥]/.test(data.error) ? data.error : '操作未完成，请稍后重试。'))
    return data
  }

  useEffect(()=>{
    if(file || !active) return
    let current = true
    async function refresh() {
      const all:Row[] = []
      let more=true
      while(current && more) {
        const page = await request<{rows:Row[];more:boolean}>({action:'list',offset:all.length})
        all.push(...page.rows)
        more=page.more
        if(current) setRows(Array.from(new Map(all.map(r=>[r.id,r])).values()))
      }
    }
    refresh().catch(cause=>{ if(current) setError(cause.message) })
    return ()=>{current=false}
  },[!!file,active])

  function edit(patch:Partial<Draft>, affectsScript=false) {
    if(!file || busy) return
    setFile({...file,draft:{...file.draft,...patch,approved:false}})
    setDirty(true)
    if(affectsScript) setStale(true)
    setNotice('')
    setError('')
  }
  function goBack() {
    if(busy || (dirty && !confirm('要放弃未保存的修改吗？'))) return
    setAnswer('');setFile(null); setPast(null); setDirty(false); setStale(false)
    setPanel(panels[0]); setError('');setNotice('');setSlide(0)
  }
  async function run(action:string,extras:Record<string,unknown>={}) {
    if(busy) return
    setBusy(action); setError('');setNotice('')
    try {
      if(action==='version'){
        const old = await request<{draft:Draft}>({action,id:file?.id,...extras})
        setPast({revision:Number(extras.revision),draft:old.draft})
        return
      }
      const input = draft && {profile:draft.profile,notes:draft.notes,duration:draft.duration,sections:draft.sections,slides:draft.slides,presentation:draft.presentation,script:draft.script}
      let next = await request<FileState>({action,id:file?.id,revision:file?.revision,draft:input,staged:action==='generate',...extras})
      while((action==='generate'||action==='append') && next.draft.pending){
        setFile(next);setDirty(false);setStale(false);setSlide(0);setPast(null)
        setBusy(next.draft.pending)
        next = await request<FileState>({action:'append',id:next.id,revision:next.revision,draft:{profile:next.draft.profile,notes:next.draft.notes,duration:next.draft.duration,sections:next.draft.sections,script:next.draft.script}})
      }
      if(action==='continue'||action==='generate') setAnswer('')
      if(action==='continue'||action==='rewrite'){
        setNotice(action==='continue'?'已保留光标前的内容，报告和演示文稿未改动':'已改写选中段落')
        requestAnimationFrame(()=>{
          const position = Number(extras.start)
          editor.current?.focus()
          editor.current?.setSelectionRange(position,position)
        })
      }
      setFile(next);setCode('');setDirty(false);setStale(false);setPast(null);setSlide(0)
      if(['generate','append','shorter','professional','warmer'].includes(action)) setPanel(panels[4])
      if(action==='save') setNotice('已保存')
    }catch(cause){ setError(cause instanceof Error ? cause.message : '请重试') }
    finally{setBusy('')}
  }
  const message = <>{error && <p role="alert">{error}</p>}{notice && <p role="status" className="success">{notice}</p>}</>
  if(!file || !draft) {
    const matches = rows.filter(r=>[r.name,r.school,r.major,r.grade].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
    return <main className="directory">
      <div className="spread"><h1>测评交付</h1>
        <button className="link" onClick={async()=>{
          const url = new URL('/assessment/?new=1',location.origin).href
          try { await navigator.clipboard.writeText(url); setNotice('已复制学生测评链接'); setError('') }
          catch { window.prompt('学生测评链接', url) }
        }}>复制学生测评链接</button>
      </div>
      <form className="lookup card" onSubmit={(e:FormEvent)=>{e.preventDefault();void run('unlock',{access_code:code.trim()})}}>
        <KeyRound size={22}/><input aria-label="学生访问码" autoComplete="off" spellCheck={false} placeholder="输入学生访问码" value={code} maxLength={128} onChange={e=>setCode(e.target.value)}/>
        <button className="primary" disabled={!code.trim()||!!busy}>{busy==='unlock'?'正在打开…':'打开档案'}<ArrowRight size={16}/></button>
      </form>
      {message}
      <section className="card archive">
        <div className="spread"><h2>学生档案</h2><label className="search"><Search size={16}/><input placeholder="姓名、学校或专业" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
        {!matches.length && <div className="empty"><FolderOpen size={38} strokeWidth={1.3}/><p>{search?'没有匹配的档案':'核验学生访问码后，档案会保存在这里'}</p></div>}
        {matches.map(row=><button key={row.id} className="student" disabled={!!busy} onClick={()=>void run('open',{id:row.id})}>
          <span className="avatar">{row.name.slice(0,1)}</span>
          <span><strong>{row.name}</strong><small>{row.school} · {row.major} · {row.grade}</small></span>
          <time>{new Date(row.updated).toLocaleDateString('zh-CN')}</time>
          <span className={row.approved?'success':''}>{row.approved?'已归档': (row.generated?'草稿':'待分析')}</span><ChevronRight size={16}/>
        </button>)}
      </section>
    </main>
  }

  return <main className="delivery">
    <button className="link" onClick={goBack} disabled={!!busy}><ArrowLeft size={16}/>学生档案</button>
    <div className="spread file-header">
      <div><h1>{draft.profile.name || '学生档案'}</h1><p>{draft.profile.school} · {draft.profile.major} · {draft.profile.grade}</p></div>
      <div className="row">
        {dirty && <button onClick={()=>void run('save')} disabled={!!busy}><Save size={16}/>保存修改</button>}
        <button className="primary" disabled={!!busy} onClick={()=>void run('generate')}><Sparkles size={16}/>{busy==='generate'?'1/3 报告与开场…':busy==='roles'?'2/3 岗位讲解…':busy==='paths'?'3/3 发展路径…':draft.script?'重新生成咨询材料':'生成咨询材料'}</button>
      </div>
    </div>
    {message}
    {draft.pending && !busy && <button onClick={()=>void run('append')}>接着生成{draft.pending==='roles'?'岗位讲解':'发展路径'}</button>}
    {draft.legacy && <p className="notice">旧版报告会在重新生成时更新。需要留存原文，可先归档。</p>}
    {stale && <p className="notice">资料有改动，可重新生成咨询材料。</p>}
    <Tabs.Root value={panel} onValueChange={v=>{setPanel(v);setSlide(0)}}>
      <Tabs.List aria-label="学生档案内容" className="segments">{panels.map(name=><Tabs.Trigger key={name} value={name}>{name}</Tabs.Trigger>)}</Tabs.List>
      <fieldset disabled={!!busy} className="card paper">
        <Tabs.Content value={panels[0]}>
          <div className="fields">{(Object.keys(labels) as Array<keyof Profile>).map(key=>{
            const props={value:draft.profile[key]||'',onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>edit({profile:{...draft.profile,[key]:e.target.value}},true)}
            const multi=['experience','question'].includes(key)
            return <label className={multi?'wide':''} key={key}>{labels[key]}{multi?<textarea {...props}/>:<input {...props}/>}</label>
          })}
          <label className="wide">顾问观察<textarea placeholder="学生在意的事，或你想接着聊的话题" value={draft.notes} onChange={e=>edit({notes:e.target.value},true)}/></label></div>
          <details><summary>原始资料 · {displayDate(file.record.submitted_at)}</summary>
            {Object.entries(file.record.profile).map(([k,v])=><p key={k}>{labels[k as keyof Profile]}　{v||'—'}</p>)}
          </details>
        </Tabs.Content>
        <Tabs.Content value={panels[1]}><ScoreView record={file.record} report={report} download={downloadReport} pdfBusy={pdfBusy}/></Tabs.Content>
        <Tabs.Content value={panels[2]}>
          <article>{draft.sections.map((s,i)=><label className="chapter" key={s.id}>{s.title}
            <textarea value={s.body} rows={Math.max(3,Math.min(16,Math.ceil(s.body.length/45)+1))} onChange={e=>edit({sections:draft.sections.map((item,j)=>i===j?{...item,body:e.target.value}:item)},true)}/>
          </label>)}</article>
        </Tabs.Content>
        <Tabs.Content value={panels[3]}>
          {visualPages?.[slide] ? <PresentationView page={visualPages[slide]}/> : pages[slide] && <div className="slide"><strong>得聘　职业规划</strong><h2>{pages[slide].title}</h2><p>{pages[slide].body}</p></div>}
          {visualPages?.[slide] && draft.presentation ? <details key={slide}><summary>编辑本页</summary>
            <label>标题<input aria-label="本页标题" maxLength={250} value={visualPages[slide].title} onChange={e=>edit({presentation:{...draft.presentation!,pages:visualPages.map((page,i)=>i===slide?{...page,title:e.target.value}:page)}})}/></label>
            <label>副标题<input aria-label="本页副标题" maxLength={350} value={visualPages[slide].subtitle} onChange={e=>edit({presentation:{...draft.presentation!,pages:visualPages.map((page,i)=>i===slide?{...page,subtitle:e.target.value}:page)}})}/></label>
            {visualPages[slide].rows.map((row,j)=><div className="fields" key={j}>{row.map((cell,k)=><label key={k}>{labelsFor(visualPages[slide].id,j)[k]||'内容'}<textarea rows={2} maxLength={600} value={cell} readOnly={visualPages[slide].id==='scores'&&k>0&&k%2===0} onChange={e=>edit({presentation:{...draft.presentation!,pages:visualPages.map((page,i)=>i!==slide?page:{...page,rows:page.rows.map((r,n)=>n!==j?r:r.map((value,m)=>m===k?e.target.value:value))})}})}/></label>)}</div>)}
          </details> : pages[slide] && <details key={slide}><summary>编辑本页</summary>
            <input aria-label="本页标题" value={pages[slide].title} onChange={e=>edit({slides:pages.map((page,i)=>i===slide?{...page,title:e.target.value}:page)})}/>
            <textarea aria-label="本页正文" value={pages[slide].body} onChange={e=>edit({slides:pages.map((page,i)=>i===slide?{...page,body:e.target.value}:page)})}/>
          </details>}
          <div className="pager"><button disabled={!slide} onClick={()=>setSlide(slide-1)}>上一页</button>{slide+1} / {visualPages?.length||pages.length}<button disabled={slide+1>=(visualPages?.length||pages.length)} onClick={()=>setSlide(slide+1)}>下一页</button></div>
        </Tabs.Content>
        <Tabs.Content value={panels[4]}>
          <div className="spread"><div className="row">{(['25','30'] as const).map(d=>
            <button key={d} aria-pressed={draft.duration===d} onClick={()=>{if(d!==draft.duration)edit({duration:d},true)}}>{d} 分钟</button>)}</div>
            {draft.script && <div className="row">{[['warmer','更亲和'],['professional','更专业'],['shorter','逐段精简']].map(([action,label])=>
              <button key={action} onClick={()=>void run(action)}>{label}</button>)}</div>}
          </div>
          {draft.coach && <details><summary>老师备忘</summary><p style={{whiteSpace:"pre-line"}}>{draft.coach}</p></details>}
          {draft.mode==='no_api_key_deterministic' && <p className="notice">本地规则草稿 · 未调用模型</p>}
          <textarea ref={editor} aria-label="咨询逐字稿" className="script" placeholder="直接写稿，或点击上方生成咨询材料" value={draft.script} onChange={e=>edit({script:e.target.value})}/>
          {draft.script && <div>
            <div className="row">
              <button onClick={()=>{
                const area=editor.current
                if(!area || area.selectionStart===area.selectionEnd) return setError('请先选中要改写的文字')
                void run('rewrite',{start:area.selectionStart,end:area.selectionEnd})
              }}>{busy==='rewrite'?'改写中…':'重写选中段'}</button>
              <span>{draft.script.length} 字符</span>
            </div>
            <label>学生刚才怎么说？<textarea rows={2} maxLength={2000} placeholder="把光标放在讲到的位置，再输入学生的回答" value={answer} onChange={e=>setAnswer(e.target.value)}/></label>
            <button disabled={!answer.trim()} onClick={()=>{
              const start=editor.current?.selectionStart
              if(!start) return setError('请先在逐字稿里点一下讲到的位置')
              void run('continue',{start,answer})
            }}>{busy==='continue'?'续写中…':'保留光标前内容，重写后文'}</button>
          </div>}
        </Tabs.Content>
        <Tabs.Content value={panels[5]}>
          <h2>{[file.prep.subject,file.prep.code,draft.profile.grade].filter(Boolean).join(' · ') || '面谈准备'}</h2>
          {dirty && <p>保存修改后更新备课资料</p>}
          <p>{file.prep.stage}</p>
          {draft.coach && <p style={{whiteSpace:'pre-line'}}>{draft.coach}</p>}
          {draft.replies?.map((reply,i)=><p key={i}>现场回答　{reply}</p>)}
          <h3>{file.prep.field || '从经历出发'} · 工作场景</h3>
          {file.prep.roles.map(r=><details key={r.title}>
            <summary>{r.title}　{r.incident}</summary>
            {r.day ? <>
              <p>{r.day}</p>
              <p><strong>面试时看什么　</strong>{r.hiring}</p>
              <p><strong>实习怎么选　</strong>{r.entry}。</p>
              <p><strong>发展与风险　</strong>{r.risk}</p>
              <p><strong>招聘样本　</strong>{r.sample}</p>
              <p>{r.ask}</p>
            </> : <><p>{r.work}。{r.cost}。</p><p>三到五年　{r.growth}。</p></>}
          </details>)}
          {file.prep.examples.map(line=><p key={line}>{line}</p>)}
          {file.prep.questions?.length ? <>
            <h3>学生接着问</h3>
            {file.prep.questions.map(item=><details key={item.question}>
              <summary>{item.question}</summary><p style={{whiteSpace:'pre-line'}}>{item.reply}</p>
            </details>)}
          </> : null}
          <h3>取舍与追问</h3>
          {file.prep.routes.map(line=><p key={line}>{line}</p>)}
          <p>{file.prep.tradeoff}</p>
          <h3>备课资料</h3>
          {file.prep.links.map(l=><p key={l.url}><a target="_blank" rel="noreferrer" href={l.url}>{l.label} ↗</a></p>)}
        </Tabs.Content>
      </fieldset>
    </Tabs.Root>
    <section className="card review spread">
      <div className="row">
        {draft.script && <button onClick={()=>navigator.clipboard.writeText(draft.script).then(()=>setNotice('逐字稿已复制')).catch(()=>setError('复制失败，请下载 TXT'))}>复制逐字稿</button>}
        <Downloads draft={draft} fail={setError} currentReport={{available:!!report,busy:pdfBusy,download:downloadReport}}/>
      </div>
      {approved ? <span className="success"><Check size={18}/>已归档</span> :
        <button disabled={!!busy} onClick={()=>void run('approve')}>归档此版本</button>}
    </section>
    {!!file.versions.length && <details className="card versions"><summary>历史交付 · {file.versions.length}</summary>
      {file.versions.map(v=><button key={v.revision} disabled={!!busy} onClick={()=>void run('version',{revision:v.revision})}>版本 {v.revision}　{new Date(v.published_at).toLocaleString('zh-CN')}</button>)}
      {past && <div className="row"><span>版本 {past.revision}</span><Downloads draft={past.draft} fail={setError} currentReport={past.draft.presentation?{available:!!report,busy:pdfBusy,download:downloadReport}:undefined}/><button aria-label="关闭历史下载" onClick={()=>setPast(null)}><X size={16}/></button></div>}
    </details>}
  </main>
}
