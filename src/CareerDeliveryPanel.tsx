import { useEffect, useState, type FormEvent } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { ArrowLeft, ArrowRight, Check, ChevronRight, Download, FolderOpen, KeyRound, Search, Save, Sparkles, X } from 'lucide-react'
import { exportFile, slidePages, type ExportKind } from './delivery-exports'
import questionBank from '../assessment/student-source/questions.server.json'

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
    occupation_codes: string[]
    probe_log?: Array<{ name: string; status: string; duration_ms: number; records?: Array<{ id: string; source?: string; title?: string }>; gaps?: string[] }>
    probe_decision?: string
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
    profile.experience && `经历（学生自述，尚未核验）：${profile.experience}`,
  ].filter(Boolean).join('\n')
  const scoreSummary = Object.entries(record.result.scores).map(([section, dimensions]) =>
    `${sectionLabels[section] || section}：${Object.entries(dimensions).map(([key, value]) => `${dimensionLabels[section]?.[key] || key} ${value}`).join('、')}`,
  ).join('\n')
  return {
    basicSituation,
    resumeText: '',
    goal: profile.direction ? `学生自述的意向方向：${profile.direction}` : '',
    concern: profile.question || '',
    focus: [
      '测评摘要（自陈探索性结果；维度分不是百分位，不代表能力、招聘资格或岗位适合度。请作为沟通假设，结合简历和经历核实。）',
      `问卷版本：${record.instrument_version}；计分版本：${record.result.version}`,


      scoreSummary,
      '职业知识以生成时重新运行的探头记录为准。记录里没有的职业保持未检索到。',
    ].join('\n'),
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
type Criterion = {name:string; result:string; evidence:string}
export type Draft = {
  profile:Profile; duration:'25'|'30'; notes:string; script:string; mode?:string
  sections:Array<{id:string; title:string; body:string}>; approved:boolean; source:string
  issues?:string[]; logs:NonNullable<AssessmentRecord['career_report']>['probe_log']
  review?:{gates:Criterion[]; quality_items:Criterion[]}
}
type FileState = {id:string; revision:number; record:AssessmentRecord; draft:Draft; versions:Array<{revision:number; published_at:number}>}
type Row = Profile & {id:string; updated:number; approved:boolean; generated:boolean}
const labels:Record<keyof Profile,string> = {name:'姓名',school:'学校',major:'专业',grade:'年级',city:'意向城市',direction:'职业方向',experience:'项目与实习经历',question:'当前困惑'}
const panels = ['学生资料','测评结果','规划报告','演示文稿','咨询逐字稿'] as const
const errors:Record<string,string> = {
  delivery_schema_missing:'档案库尚未初始化，请联系管理员。',
  assessment_not_found:'没有找到这份测评，请核对学生访问码。',
  invalid_access_code:'请检查学生访问码的格式。',
  agent_session_required:'请重新登录后继续。',
  revision_conflict:'其他窗口已保存新版本。请先保留修改，再重新打开这份档案。',
  review_required:'请先保存并处理待核对项。',
  analysis_required:'资料已更新，请重新生成逐字稿。',
  invalid_request:'请检查必填信息或文本长度。',
  assessment_rate_limited:'查询较多，请稍后再试。',
}

function ScoreView({record}:{record:AssessmentRecord}) {
  return <>
    <div className="score-grid">{Object.entries(record.result.scores).map(([key,values])=>
      <section key={key} className={'score '+key}>
        <h3>{sectionLabels[key].split(' · ')[0]}</h3>
        {Object.entries(values).map(([id,score])=><div className="bar" key={id}>
          <div>{dimensionLabels[key][id]}<b>{score}</b></div>
          <meter value={score} min={0} max={100} aria-label={dimensionLabels[key][id]}/>
        </div>)}
      </section>)}</div>
    <details><summary>原始答卷 · 104 题</summary>
      {questionBank.questions.map(q=><div className="answer" key={q.id}><span>{q.text}</span><b>{record.answers[q.id]}</b></div>)}
    </details>
  </>
}

function Downloads({draft,fail}:{draft:Draft;fail:(message:string)=>void}) {
  const [busy,setBusy] = useState(false)
  async function download(kind:ExportKind) {
    setBusy(true)
    try { await exportFile(draft,kind) }
    catch { fail('下载失败，请重试。') }
    finally { setBusy(false) }
  }
  return <div className="row">{(['PDF','PPTX','TXT'] as const).map(kind=>
    <button key={kind} disabled={busy} onClick={()=>void download(kind)}><Download size={15}/>{kind}</button>)}</div>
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
  const [reviewed,setReviewed] = useState(false)
  const [past,setPast] = useState<{revision:number; draft:Draft}|null>(null)
  const [slide,setSlide] = useState(0)
  const draft = file?.draft
  const approved = !!draft?.approved && !dirty
  const pages = draft && panel === panels[3] ? slidePages(draft) : []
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
    setReviewed(false)
    setNotice('')
    setError('')
  }
  function goBack() {
    if(busy || (dirty && !confirm('要放弃未保存的修改吗？'))) return
    setFile(null); setPast(null); setDirty(false); setStale(false); setReviewed(false)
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
      const input = draft && {profile:draft.profile,notes:draft.notes,duration:draft.duration,sections:draft.sections,script:draft.script}
      const next = await request<FileState>({action,id:file?.id,revision:file?.revision,draft:input,reviewed,...extras})
      setFile(next);setCode('');setDirty(false);setStale(false);setReviewed(false);setPast(null);setSlide(0)
      if(['generate','shorter','professional','warmer'].includes(action)) setPanel(panels[4])
      if(action==='save') setNotice('已保存')
      if(action==='approve') setNotice('已归档，可下载交付文件')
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
          <span className={row.approved?'success':''}>{row.approved?'已归档': (row.generated?'待复核':'待分析')}</span><ChevronRight size={16}/>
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
        <button className="primary" disabled={!!busy} onClick={()=>void run('generate')}><Sparkles size={16}/>{busy==='generate'?'正在分析…':draft.script?'重新生成逐字稿':'生成逐字稿'}</button>
      </div>
    </div>
    {message}
    {stale && <p className="notice">资料或报告已修改，请重新生成逐字稿。</p>}
    <Tabs.Root value={panel} onValueChange={v=>{setPanel(v);setSlide(0)}}>
      <Tabs.List aria-label="学生档案内容" className="segments">{panels.map(name=><Tabs.Trigger key={name} value={name}>{name}</Tabs.Trigger>)}</Tabs.List>
      <fieldset disabled={!!busy} className="card paper">
        <Tabs.Content value={panels[0]}>
          <div className="fields">{(Object.keys(labels) as Array<keyof Profile>).map(key=>{
            const props={value:draft.profile[key]||'',onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>edit({profile:{...draft.profile,[key]:e.target.value}},true)}
            const multi=['experience','question'].includes(key)
            return <label className={multi?'wide':''} key={key}>{labels[key]}{multi?<textarea {...props}/>:<input {...props}/>}</label>
          })}
          <label className="wide">顾问观察<textarea placeholder="补充面谈中确认的事实或判断" value={draft.notes} onChange={e=>edit({notes:e.target.value},true)}/></label></div>
          <details><summary>原始资料 · {displayDate(file.record.submitted_at)}</summary>
            {Object.entries(file.record.profile).map(([k,v])=><p key={k}>{labels[k as keyof Profile]}　{v||'—'}</p>)}
          </details>
        </Tabs.Content>
        <Tabs.Content value={panels[1]}><ScoreView record={file.record}/></Tabs.Content>
        <Tabs.Content value={panels[2]}>
          <article>{draft.sections.map((s,i)=><label className="chapter" key={s.id}>{s.title}
            <textarea value={s.body} rows={Math.max(3,Math.min(16,Math.ceil(s.body.length/45)+1))} onChange={e=>edit({sections:draft.sections.map((item,j)=>i===j?{...item,body:e.target.value}:item)},true)}/>
          </label>)}</article>
        </Tabs.Content>
        <Tabs.Content value={panels[3]}>
          {pages[slide] && <div className="slide"><strong>得聘　职业规划</strong><h2>{pages[slide].title}</h2><p>{pages[slide].body}</p></div>}
          <div className="pager"><button disabled={!slide} onClick={()=>setSlide(slide-1)}>上一页</button>{slide+1} / {pages.length}<button disabled={slide+1>=pages.length} onClick={()=>setSlide(slide+1)}>下一页</button></div>
        </Tabs.Content>
        <Tabs.Content value={panels[4]}>
          <div className="spread"><div className="row">{(['25','30'] as const).map(d=>
            <button key={d} aria-pressed={draft.duration===d} onClick={()=>{if(d!==draft.duration)edit({duration:d},true)}}>{d} 分钟</button>)}</div>
            {draft.script && !stale && <div className="row">{[['warmer','更亲和'],['professional','更专业'],['shorter','逐段精简']].map(([action,label])=>
              <button key={action} onClick={()=>void run(action)}>{label}</button>)}</div>}
          </div>
          {draft.mode==='no_api_key_deterministic' && <p className="notice">本地规则草稿 · 未调用模型</p>}
          {draft.script && !stale ? <textarea aria-label="咨询逐字稿" className="script" value={draft.script} onChange={e=>edit({script:e.target.value})}/> :
            <div className="empty"><Sparkles size={28}/><p>选好时长后，点击上方生成逐字稿</p></div>}
        </Tabs.Content>
      </fieldset>
    </Tabs.Root>
    {draft.script && !stale && <section className="card review">
      {dirty ? <p>保存后重新检查稿件</p> : <>
        {!!draft.issues?.length && <div role="alert">{draft.issues.map(issue=><p key={issue}>{issue}</p>)}</div>}
        {approved ? <div className="spread"><h3 className="success"><Check size={18}/>已复核</h3><div className="row"><button onClick={()=>navigator.clipboard.writeText(draft.script).then(()=>setNotice('逐字稿已复制')).catch(()=>setError('复制失败，请下载 TXT'))}>复制逐字稿</button><Downloads draft={draft} fail={setError}/></div></div>
          : <div className="spread"><label className="check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>已核对报告、逐字稿和职业建议</label>
            <button disabled={!!busy || !reviewed || !!draft.issues?.length} className="primary" onClick={()=>void run('approve')}>确认交付</button></div>}
        <details><summary>质量检查与检索依据</summary>
          {draft.review?.quality_items.map(item=><p key={item.name}>{item.name} · {item.result}　{item.evidence}</p>)}
          {draft.logs?.map(log=><details key={log.name}><summary>{log.name} · {log.status} · {log.duration_ms} ms</summary><pre>{JSON.stringify(log,null,2)}</pre></details>)}
        </details>
      </>}
    </section>}
    {!!file.versions.length && <details className="card versions"><summary>历史交付 · {file.versions.length}</summary>
      {file.versions.map(v=><button key={v.revision} disabled={!!busy} onClick={()=>void run('version',{revision:v.revision})}>版本 {v.revision}　{new Date(v.published_at).toLocaleString('zh-CN')}</button>)}
      {past && <div className="row"><span>版本 {past.revision}</span><Downloads draft={past.draft} fail={setError}/><button aria-label="关闭历史下载" onClick={()=>setPast(null)}><X size={16}/></button></div>}
    </details>}
  </main>
}
