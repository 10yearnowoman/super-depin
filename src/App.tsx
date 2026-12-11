import { agentAccessMessage, satisfiedConditions } from './lib/runtime-status'
import { useEffect, useState } from 'react'
import type { FormState, RefinementAction, Result, TaskMode } from './types'
import { hasForbiddenClaim, isCareerScriptClean, modeLabel } from './lib/guards'
import CareerDeliveryPanel from './CareerDeliveryPanel'
import { ArrowRight, MessagesSquare, NotebookPen, BriefcaseBusiness, ContactRound, FileText } from 'lucide-react'

function formatApiError(payload: Record<string, unknown>, fallback: string): string {
  const message = typeof payload.error === 'string' && payload.error ? payload.error : fallback
  const errorType = typeof payload.error_type === 'string' && payload.error_type ? payload.error_type : ''
  return errorType ? `${message}（${errorType}）` : message
}

const initialForm: FormState = {
  salesContext: { source_channel:'校园地推', customer_role:'学生本人', facts:{} },
  studentMessage: '', previousChat: '', background: '', teacherNotes: '', product: '尚未确定',
  firstInquiry: true, explicitPriceFollowup: false, nextStep: '', basicSituation: '', resumeText: '',
  goal: '', concern: '', duration: '30', focus: '',
}

const products = ['初步职业规划', '中文简历优化', '完整职业规划', '远程PTA', '远程人事实习', '人事实地实习', '应届生求职陪跑', '全职岗位匹配及内推', '一对一科研', '实习科研双料项目', '尚未确定']

function TextArea({ label, value, onChange, placeholder, required = false }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; required?: boolean }) {
  return <label className="field"><span>{label}{required && <b className="required"> *</b>}</span><textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} /></label>
}

function Composer({ mode }: { mode: TaskMode }) {
  const [form, setForm] = useState<FormState>(initialForm)
  const [result, setResult] = useState<Result | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [previewCode, setPreviewCode] = useState('')
  const [previewCodeRequired, setPreviewCodeRequired] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [previewSubmitting, setPreviewSubmitting] = useState(false)
  const [pendingAction, setPendingAction] = useState<RefinementAction | null>(null)
  const [copied, setCopied] = useState(false)

  const recordFact = (key: string, value: string) => setForm(old => { const facts = {...old.salesContext.facts}; if (!value) delete facts[key]; else facts[key] = {value:['applicationIntent','studentParticipation','goalsAligned','valueAcknowledged','serviceNatureKnown','problemUnderstood'].includes(key) ? value === 'true' : value, evidence:`工作人员根据本轮或前文确认 ${key}：${value}`}; return {...old,salesContext:{...old.salesContext,facts}} })
  const update = (key: keyof FormState, value: string | boolean) => setForm((old) => ({ ...old, [key]: value }))
  const actionButtons: Array<[RefinementAction, string]> = [['regenerate', '重新生成'], ['warmer', '更亲和'], ['professional', '更专业'], ['shorter', '更简短']]
  async function generate(action: RefinementAction = 'reanalyze') {
    if (mode !== 'career_script' && !form.studentMessage.trim()) { setError('请先填写学生原话。'); return }
    if (mode === 'career_script' && !form.basicSituation.trim() && !form.resumeText.trim() && !form.goal.trim()) { setError('请至少填写学生基本情况、简历文字或目标。'); return }
    setLoading(true); setError(''); setNotice(''); setCopied(false)
    try {
      const response = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ mode, form, action, snapshot: action === 'reanalyze' ? undefined : result }) })
      const payload = await response.json()
      if (response.status === 401 && payload.code_required === true) {
        setPendingAction(action)
        setPreviewCodeRequired(true)
        setPreviewError('')
        return
      }
      if (!response.ok) throw new Error(formatApiError(payload, '生成失败，请稍后重试。'))
      setResult(payload as Result)

      if ((payload as Result).execution_mode === 'real_model') setNotice('模型草稿 · 待复核')
      if ((payload as Result).execution_mode === 'rules_with_model_explanation') setNotice('规则草稿 · 模型辅助分析')
      if ((payload as Result).execution_mode === 'rules') setNotice('规则草稿 · 未调用模型')
      if ((payload as Result).demo_mode) setNotice('当前为演示模式，未调用真实模型。')
      if ((payload as Result).model_error) setNotice('模型暂不可用，已保留规则草稿。')
      if ((payload as Result).model_call_made === false && (payload as Result).execution_mode === 'real_model') setNotice('本次未调用模型。')
    } catch (err) { setError(err instanceof Error ? err.message : '生成失败，请稍后重试。') }
    finally { setLoading(false) }
  }

  async function unlockPreview() {
    if (!previewCode.trim()) { setPreviewError('请输入得聘Agent访问码。'); return }
    setPreviewSubmitting(true); setPreviewError(''); setError('')
    try {
      const response = await fetch('/api/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ access_code: previewCode }) })
      const payload = await response.json()
      if (!response.ok) throw new Error(agentAccessMessage(payload))
      const retryAction = pendingAction || 'reanalyze'
      setPreviewCode(''); setPreviewCodeRequired(false); setPendingAction(null)
      await generate(retryAction)
    } catch (err) {
      const message = err instanceof Error ? err.message : '访问码验证失败，请重试。'
      setPreviewError(message)
      if (message.includes('尚未配置')) setError(message)
    } finally { setPreviewSubmitting(false) }
  }

  async function copyReply() {
    if (!result) return
    if (mode === 'career_script' && (!isCareerScriptClean(result.recommended_reply) || hasForbiddenClaim(result.recommended_reply))) {
      setError('请先核对稿件中的销售用语或承诺。')
      return
    }
    try { await navigator.clipboard.writeText(result.recommended_reply) }
    catch { setError('复制失败，请选中文本复制。'); return }
    setCopied(true); setTimeout(() => setCopied(false), 1600)
  }

  return <main className="workspace">
      <section className="card input-card"><div className="card-heading"><h2>{modeLabel(mode)}</h2></div>
        {mode !== 'career_script' ? <>
          <div className="grid two"><label className="field"><span>来源渠道</span><select value={form.salesContext.source_channel} onChange={e=>setForm({...form,salesContext:{...form.salesContext,source_channel:e.target.value as FormState['salesContext']['source_channel']}})}>{['校园地推','小红书','视频号家长'].map(v=><option key={v}>{v}</option>)}</select></label><label className="field"><span>咨询者</span><select value={form.salesContext.customer_role} onChange={e=>setForm({...form,salesContext:{...form.salesContext,customer_role:e.target.value as FormState['salesContext']['customer_role']}})}><option>学生本人</option><option>家长</option></select></label></div>
          <label className="field"><span>岗位范围</span><select value={form.salesContext.view || 'all'} onChange={e=>setForm({...form,salesContext:{...form.salesContext,view:e.target.value as 'all'|'media'}})}><option value="all">全品类</option><option value="media">传媒</option></select></label><label className="field"><span>岗位 ID</span><input value={form.salesContext.selected_job_id || ''} onChange={e=>setForm({...form,salesContext:{...form.salesContext,selected_job_id:e.target.value}})} placeholder="选填" /></label><details><summary>已确认信息</summary><div className="grid two">{([['targetRole','目标岗位'],['targetCompany','目标企业'],['correctiveEvidence','客户纠正判断的反证'],['need','实际需求'],['experience','口述经历'],['major','专业'],['grade','年级'],['city','地点'],['duration','可参与月数'],['availableFrom','可到岗日期 YYYY-MM-DD'],['objection','具体异议'],['outcome','结果：成交/回流/不继续']] as const).map(([key,label])=><label className="field" key={key}><span>{label}</span><input value={String(form.salesContext.facts[key]?.value ?? '')} onChange={e=>recordFact(key,e.target.value)} /></label>)}<label className="field"><span>实习形式</span><select value={String(form.salesContext.facts.mode?.value ?? '')} onChange={e=>recordFact('mode',e.target.value)}><option value="">待确认</option>{['线上PTA','远程人事实习','实地人事实习'].map(v=><option key={v}>{v}</option>)}</select></label>{([['serviceNatureKnown','已理解付费项目与公开招聘的区别'],['problemUnderstood','已理解当前问题'],['applicationIntent','准备申请'],['studentParticipation','学生本人愿意参与'],['goalsAligned','家长与学生目标一致'],['valueAcknowledged','客户认可价值方向']] as const).map(([key,label])=><label className="field" key={key}><span>{label}</span><select value={String(form.salesContext.facts[key]?.value ?? '')} onChange={e=>recordFact(key,e.target.value)}><option value="">尚未确认</option><option value="true">原话已确认：是</option><option value="false">原话已确认：否</option></select></label>)}</div></details>

          <TextArea label="学生原话" required value={form.studentMessage} onChange={(v) => update('studentMessage', v)} placeholder="粘贴学生的消息" />
          <TextArea label="前文聊天" value={form.previousChat} onChange={(v) => update('previousChat', v)} placeholder="最近几轮对话" />
          <TextArea label="学生背景" value={form.background} onChange={(v) => update('background', v)} placeholder="学校、专业、年级、毕业时间、状态、地区、方向、经历等" />
          {mode === 'product_consultation' && <div className="grid two"><label className="field"><span>学生咨询的产品</span><select value={form.product} onChange={(e) => update('product', e.target.value)}>{products.map((p) => <option key={p}>{p}</option>)}</select></label><label className="field"><span>希望推进的下一步</span><input value={form.nextStep} onChange={(e) => update('nextStep', e.target.value)} placeholder="例如：先判断适配度" /></label><label className="check"><input type="checkbox" checked={form.firstInquiry} onChange={(e) => update('firstInquiry', e.target.checked)} /> 第一次询价</label><label className="check"><input type="checkbox" checked={form.explicitPriceFollowup} onChange={(e) => update('explicitPriceFollowup', e.target.checked)} /> 再次明确追问价格</label></div>}
          <TextArea label="老师备注" value={form.teacherNotes} onChange={(v) => update('teacherNotes', v)} placeholder="选填" />
        </> : <>
          <TextArea label="学生基本情况" value={form.basicSituation} onChange={(v) => update('basicSituation', v)} placeholder="学校、专业、年级、毕业时间、求职状态等" />
          <TextArea label="简历文字" value={form.resumeText} onChange={(v) => update('resumeText', v)} placeholder="选填：粘贴已经脱敏的简历文字" />
          <TextArea label="意向行业和岗位" value={form.goal} onChange={(v) => update('goal', v)} placeholder="行业、岗位、地区和时间" />
          <TextArea label="学生当前困惑" value={form.concern} onChange={(v) => update('concern', v)} placeholder="学生最希望这次沟通解决什么" />
          <TextArea label="顾问观察" value={form.teacherNotes} onChange={(v) => update('teacherNotes', v)} placeholder="补充面谈中确认的事实或判断" />
          <div className="grid two"><label className="field"><span>目标沟通时长</span><select value={form.duration} onChange={(e) => update('duration', e.target.value)}><option value="30">30 分钟</option><option value="25">25 分钟</option></select></label></div>
          <TextArea label="测评摘要与顾问关注点" value={form.focus} onChange={(v) => update('focus', v)} placeholder="希望重点讨论的内容" />

        </>}
        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert demo">{notice}</div>}
      {previewCodeRequired && <div className="preview-access alert demo"><label className="field"><span>得聘Agent访问码</span><input type="password" value={previewCode} onChange={(e) => setPreviewCode(e.target.value)} placeholder="输入工作台访问码" autoComplete="current-password" /></label>{previewError && <div className="preview-error" role="alert">{previewError}</div>}<button className="preview-submit" onClick={unlockPreview} disabled={previewSubmitting}>{previewSubmitting ? '正在验证…' : '进入工作台'}</button></div>}
        <button className="primary" onClick={() => generate()} disabled={loading}>{loading ? '正在生成…' : mode === 'career_script' ? '生成职业规划逐字稿' : '生成回复'}</button>
        <div className="privacy-note">{mode === 'career_script' ? '请先脱敏，填写的资料将用于模型分析。' : '请使用脱敏资料。'}</div>
      </section>
      <section className="result-column">
        {result ? <>
          {result.sales_brain && <section className="card"><h2>{result.sales_brain.current_stage}</h2><p>客户渠道：{result.sales_brain.source_channel}；咨询者：{result.sales_brain.customer_role}</p><details open><summary>内部诊断 · 已确认事实与通关证据</summary><p>以下是已录入的事实及证据；布尔值为否或格式无效的事实不表示通关。</p><ul>{Object.entries(result.sales_brain.verified_facts).map(([key,item])=><li key={key}>{key}：{String(item.value)}；依据：{item.evidence}</li>)}</ul><List label="已满足的匹配条件" items={satisfiedConditions(result.sales_brain)} /><List label="尚缺或无效的匹配条件" items={result.sales_brain.missing_information} /><p>申请意愿：{result.sales_brain.verified_facts.applicationIntent?.value === true ? '已满足' : '未满足'}；付费服务性质认知：{result.sales_brain.verified_facts.serviceNatureKnown?.value === true ? '已满足' : '未满足'}；{result.sales_brain.customer_role === '家长' ? `学生参与意愿：${result.sales_brain.verified_facts.studentParticipation?.value === true ? '已满足' : '未满足'}；家长与学生目标一致：${result.sales_brain.verified_facts.goalsAligned?.value === true ? '已满足' : '未满足'}` : '学生本人咨询，不使用家长附加条件'}</p></details><p>{result.sales_brain.transition_reason}</p><p>下一步：{result.sales_brain.next_best_action}</p><p>建议只问：{result.sales_brain.next_best_question}</p><p>价值共识：{result.sales_brain.value_alignment_status}</p>{result.sales_brain.jd_references.map((entry,index)=>{ const ref=entry as {role:string;label:string;duties:string[];skills:string[]}; return <div key={index}><strong>{ref.role} · {ref.label}</strong><List label="职责参考" items={ref.duties} /><List label="能力参考，非企业硬门槛" items={ref.skills} /></div>})}<p>匹配条件：{result.sales_brain.match_ready?'充分，可核实岗位':'待补充'}；项目报价：{result.sales_brain.quote_allowed?'仅限已确认项目':'未满足'}</p><p>规则判断草稿，须人工审阅。仅显示已接入的资料；行业参考不等于企业正式JD。</p>{result.sales_brain.matches.map(job=><div key={job.job_id}><h3>{job.title} · {job.job_id}</h3><p>{job.company}；{job.start_window}</p><List label="适配依据" items={job.fit_reasons} /><List label="不适配条件" items={job.disqualifiers} /><List label="尚待确认" items={job.pending_confirmation} /><p>建议核实：{job.next_verification_question}</p><p>具体到岗：{job.confirmed_start_date || '待项目方确认'}；售价：{result.sales_brain?.quote_allowed && job.eligible && job.price_confirmed ? `${job.customer_price}元` : '不得自动确认报价'}</p></div>)}{result.model_commentary && <div><strong>模型解释 · 内部参考，不作为已确认事实</strong><p>{result.model_commentary}</p></div>}</section>}


          <section className="card reply-card"><div className="card-heading"><div><h2>{mode === 'career_script' ? '逐字稿' : '回复草稿'}</h2></div><button className="copy" onClick={copyReply}>{copied ? '已复制' : '复制回复'}</button></div><textarea className="reply-editor" value={result.recommended_reply} onChange={(e) => setResult({ ...result, recommended_reply: e.target.value })} /><div className="refine-row">{actionButtons.map(([action, label]) => <button key={action} onClick={() => generate(action)} disabled={loading}>{label}</button>)}<button className="reanalyze" onClick={() => generate('reanalyze')} disabled={loading}>重新分析</button></div><p className="hint"></p></section>
          <section className="card internal-card"><div className="card-heading"><div><h2>内部判断</h2></div><span className="warning-pill">内部参考，请勿复制给学生</span></div><div className="analysis-grid"><Info label="学生类型" value={result.internal_analysis.student_type} /><Info label="当前阶段" value={result.internal_analysis.current_stage} /><Info label="核心需求" value={result.internal_analysis.core_need} /><Info label="本轮目标" value={result.internal_analysis.reply_goal} /></div><List label="缺失信息" items={result.internal_analysis.missing_information} /><List label="风险" items={result.internal_analysis.risk_flags} /><div className={result.internal_analysis.manual_review_required ? 'manual required-manual' : 'manual'}><strong>{result.internal_analysis.manual_review_required ? '需要人工确认' : '暂不需要人工确认'}</strong>{result.internal_analysis.manual_review_reason && <span>{result.internal_analysis.manual_review_reason}</span>}</div>{result.uncertain_items.length > 0 && <List label="待核验项" items={result.uncertain_items} />}</section>
          {mode === 'product_consultation' && <section className="card product-summary"><div className="card-heading"><div><h2>产品核验摘要</h2></div><span className="warning-pill">发送前人工复核</span></div><div className="analysis-grid"><Info label="适配度" value={result.internal_analysis.product_fit || '待判断'} /><Info label="报价状态" value={result.internal_analysis.quote_status || '待判断'} /><Info label="服务范围" value={result.internal_analysis.service_scope || '待核验'} /></div><List label="关键限制" items={result.internal_analysis.key_limits || []} /></section>}
          <section className="facts"><span>依据</span>{result.facts_used.map((fact) => <em key={fact}>{fact}</em>)}{hasForbiddenClaim(result.recommended_reply) && <b className="danger">检测到需复核表达</b>}{mode === 'career_script' && !isCareerScriptClean(result.recommended_reply) && <b className="danger">逐字稿疑似包含产品/报价词，请人工复核</b>}</section>
        </> : <div className="empty card"><FileText size={36} strokeWidth={1.4} /><h2>{mode === 'career_script' ? '逐字稿预览' : '回复预览'}</h2><p>生成后在这里编辑和复制</p></div>}
      </section>
    </main>
}

function Info({ label, value }: { label: string; value: string }) { return <div className="info"><span>{label}</span><strong>{value || '—'}</strong></div> }
function List({ label, items }: { label: string; items: string[] }) { return <div className="list"><span>{label}</span>{items.length ? <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p>无</p>}</div> }

export default App
const modules = [
  ['student_reply','回复学生',MessagesSquare],
  ['product_consultation','产品咨询',BriefcaseBusiness],
  ['career_script','职业规划逐字稿',NotebookPen],
  ['delivery','测评交付',ContactRound],
] as const

function App() {
  const [session, setSession] = useState<'checking'|'locked'|'ready'>('checking')
  const [code,setCode] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [tab,setTab] = useState<TaskMode|'delivery'>(location.hash === '#delivery' ? 'delivery' : 'student_reply')
  const [editing,setEditing] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/api/preview',{cache:'no-store'}).then(r => r.json()).then(data => {
      if (active) setSession(data.authenticated ? 'ready' : 'locked')
    }).catch(() => { if (active) setSession('locked') })
    return () => { active = false }
  },[])
  async function login() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/preview', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({access_code:code.trim()})})
      const data = await response.json()
      if (!response.ok) throw new Error(agentAccessMessage(data))
      setCode('')
      setSession('ready')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '请稍后重试') }
    finally { setBusy(false) }
  }
  function navigate(next: typeof tab) {
    if (next === tab || (editing && !confirm('离开后未保存的修改将丢失，继续吗？'))) return
    setEditing(false)
    setTab(next)
    history.replaceState(null,'',location.pathname + (next === 'delivery' ? '#delivery' : ''))
  }
  if (session === 'checking') return <main className="center" role="status">正在打开工作台…</main>
  const brand = <div className="brand"><span className="mark">D</span>得聘</div>
  return <>
    {session === 'locked' && <main className="center login">
      <form className="card" onSubmit={e => { e.preventDefault(); void login() }}>
        {brand}<h1>老师工作台</h1>
        <input autoFocus type="password" placeholder="老师访问码" aria-label="老师访问码" autoComplete="current-password" value={code} onChange={e=>setCode(e.target.value)} />
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy || !code.trim()}>进入工作台<ArrowRight size={18}/></button>
      </form>
    </main>}
    <div hidden={session !== 'ready'} className="shell">
      <header className="topbar">{brand}
        <nav aria-label="工作台">{modules.map(([key,label,Icon]) =>
          <button key={key} aria-current={key === tab ? 'page' : undefined} onClick={()=>navigate(key)}><Icon size={17}/>{label}</button>)}
        </nav>
      </header>
      {tab === 'delivery' ? <CareerDeliveryPanel setEditing={setEditing} onExpire={()=>setSession('locked')} active={session === 'ready'}/> : <Composer key={tab} mode={tab}/>}
    </div>
  </>
}
