import { useEffect, useState, type FormEvent } from 'react'
import { agentAccessMessage } from './lib/runtime-status'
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
      `霍兰德前三代码：${record.result.r_code}（仅兴趣探索，不作岗位匹配结论）`,
      `价值观前三维：${record.result.top_values.map(key => dimensionLabels.VALUES[key] || key).join('、')}`,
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

export default function CareerDeliveryPanel({
  onUseForCareer,
  resolverPath = '/api/customer/assessment/resolve',
}: {
  onUseForCareer?: (context: AssessmentCareerContext) => void
  resolverPath?: string
} = {}) {
  const [accessCode, setAccessCode] = useState('')
  const [showAccessCode, setShowAccessCode] = useState(false)
  const [record, setRecord] = useState<AssessmentRecord | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [agentAccessCode, setAgentAccessCode] = useState('')
  const [agentAuthenticated, setAgentAuthenticated] = useState(false)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [agentAuthLoading, setAgentAuthLoading] = useState(false)
  const [agentAuthError, setAgentAuthError] = useState('')

  useEffect(() => {
    let active = true
    fetch('/api/preview', { method: 'GET', credentials: 'include', cache: 'no-store' })
      .then(async response => {
        const payload = await response.json()
        if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'agent_session_status_unavailable')
        if (active) setAgentAuthenticated(payload.authenticated === true)
      })
      .catch(() => { if (active) setAgentAuthenticated(false) })
      .finally(() => { if (active) setSessionChecked(true) })
    return () => { active = false }
  }, [])

  async function unlockAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!agentAccessCode.trim()) {
      setAgentAuthError('请输入得聘Agent访问码。')
      return
    }
    setAgentAuthLoading(true)
    setAgentAuthError('')
    try {
      const response = await fetch('/api/preview', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ access_code: agentAccessCode }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(agentAccessMessage(payload))
      setAgentAccessCode('')
      setAgentAuthenticated(true)
    } catch (cause) {
      setAgentAuthError(cause instanceof Error ? cause.message : '访问码验证失败，请重试。')
    } finally {
      setAgentAuthLoading(false)
    }
  }

  async function resolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!agentAuthenticated) {
      setError('请先使用得聘Agent访问码进入工作台。')
      return
    }
    const code = accessCode.trim()
    if (!code) {
      setError('请输入学生收到的访问码。')
      setRecord(null)
      return
    }
    setLoading(true)
    setRecord(null)
    setError('')
    try {
      const response = await fetch(resolverPath, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'content-type': 'application/json', ...(resolverPath === '/api/assessment/resolve' ? { 'x-requested-with': 'DEPIN-AGENT' } : {}) },
        body: JSON.stringify({ access_code: code }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        if (payload?.error === 'agent_session_required') setAgentAuthenticated(false)
        throw new Error(assessmentResolveErrorMessage(response.status, payload?.error))
      }
      setRecord(payload as AssessmentRecord)
      setAccessCode('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '查询未完成，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }

  const scoreDimensionCount = record ? Object.values(record.result.scores).reduce((count, dimensions) => count + Object.keys(dimensions).length, 0) : 0
  const integrity = record ? record.integrity || {
    answers_complete: Object.keys(record.answers).length === 104,
    score_dimensions: scoreDimensionCount,
    version_matches: record.instrument_version === record.result.version,
  } : null

  return <section className="assessment-delivery">
    <h2>299职业规划交付</h2>
    <p>先使用得聘Agent访问码进入工作台，再输入学生提交104题后收到的测评访问码。两种访问码用途不同；学生档案只由服务端在有效Agent会话中查询。</p>
    {!sessionChecked ? <p role="status">正在验证得聘Agent访问会话…</p> : !agentAuthenticated ? <form onSubmit={event => void unlockAgent(event)}>
      <label className="field"><span>得聘Agent访问码</span>
        <input type="password" autoComplete="current-password" spellCheck={false} value={agentAccessCode} onChange={event => setAgentAccessCode(event.target.value)} placeholder="输入工作台访问码" />
      </label>
      {agentAuthError && <p className="delivery-error" role="alert">{agentAuthError}</p>}
      <button type="submit" disabled={agentAuthLoading}>{agentAuthLoading ? '正在验证…' : '进入工作台'}</button>
    </form> : <>
      <p className="delivery-integrity" role="status">得聘Agent会话已验证。以下学生访问码仅用于定位一份测评档案。</p>
      <form onSubmit={event => void resolve(event)}>
        <label className="field"><span>学生测评访问码</span>
          <div className="assessment-code-control">
            <input id="student-assessment-code" type={showAccessCode ? 'text' : 'password'} autoComplete="off" spellCheck={false} maxLength={128} value={accessCode} onChange={event => setAccessCode(event.target.value)} placeholder="DP-••••-••••-••••-••••-••••" />
            <button className="assessment-code-toggle" type="button" aria-controls="student-assessment-code" aria-pressed={showAccessCode} onClick={() => setShowAccessCode(value => !value)}>{showAccessCode ? '隐藏' : '显示'}</button>
          </div>
        </label>
        <button type="submit" disabled={loading}>{loading ? '正在查询…' : '解析学生测评访问码'}</button>
      </form>
    </>}
    {error && <p className="delivery-error" role="alert">{error}</p>}
    {record && <div className="delivery-record">
      <h3>学生资料</h3>
      <dl className="delivery-profile">
        <dt>姓名</dt><dd>{record.profile.name}</dd>
        <dt>学校</dt><dd>{record.profile.school}</dd>
        <dt>专业</dt><dd>{record.profile.major}</dd>
        <dt>年级</dt><dd>{record.profile.grade}</dd>
        {record.profile.city && <><dt>城市</dt><dd>{record.profile.city}</dd></>}
        {record.profile.direction && <><dt>目标方向</dt><dd>{record.profile.direction}</dd></>}
        {record.profile.experience && <><dt>已有经历</dt><dd>{record.profile.experience}</dd></>}
        {record.profile.question && <><dt>关注问题</dt><dd>{record.profile.question}</dd></>}
        <dt>提交时间</dt><dd>{displayDate(record.submitted_at)}</dd>
        <dt>问卷版本</dt><dd>{record.instrument_version}</dd>
      </dl>

      <h3>计分结果</h3>
      <p>兴趣代码：<strong>{record.result.r_code}</strong>　工作价值前三：<strong>{record.result.top_values.join('、') || '—'}</strong></p>
      {Object.entries(record.result.scores).map(([section, dimensions]) => <div className="delivery-score-section" key={section}>
        <strong>{sectionLabels[section] || section}</strong>
        <div className="delivery-scores">{Object.entries(dimensions).map(([dimension, value]) => <span key={dimension}><b>{dimensionLabels[section]?.[dimension] || dimension}</b><small>{dimension} · {value}</small></span>)}</div>
      </div>)}

      {record.career_report?.probe_log?.length ? <details className="delivery-probes">
        <summary>探头运行记录（顾问可见，不进入学生报告）</summary>
        <ul>{record.career_report.probe_log.map(probe => <li key={probe.name}>{probe.name} · {probe.status} · {probe.duration_ms} ms · {(probe.records || []).map(item => item.id).slice(0, 4).join('、') || '无记录'}{probe.gaps?.length ? ` · ${probe.gaps.join('、')}` : ''}</li>)}</ul>
      </details> : null}
      {record.career_report?.sections?.length ? <div className="delivery-report">
        <h3>八节职业讨论</h3>
        <p>与测评报告使用同一份文本。职业标题来自 O*NET 31.0，是美国参考，不是中国招聘事实。</p>
        {record.career_report.sections.map(section => <section key={section.id}>
          <h4>{section.title}</h4>
          <p>{section.body}</p>
        </section>)}
      </div> : null}

      <div className={integrity?.version_matches && integrity.answers_complete && integrity.score_dimensions === 19 ? 'delivery-integrity' : 'delivery-integrity warning'} role="status">
        <strong>{integrity?.version_matches ? '数据状态：版本一致' : '异常：问卷与计分版本不一致'}</strong>
        <span>{Object.keys(record.answers).length}/104题答案 · {integrity?.score_dimensions}/19个维度</span>
        {record.consent_version && <span>同意版本：{record.consent_version}{record.consent_at ? ` · ${displayDate(record.consent_at)}` : ''}</span>}
      </div>

      {onUseForCareer && <button className="adopt-assessment" type="button" onClick={() => onUseForCareer(buildCareerContext(record))}>采用此测评生成职业规划</button>}
      <p className="assessment-limit">分数仅为自陈探索信息，不是经验证的百分位、能力结论或招聘适配度；后续建议须结合简历、目标岗位和顾问核实。</p>

      <details className="delivery-answers">
        <summary>查看104题原始答案（{Object.keys(record.answers).length}/104）</summary>
        <div className="delivery-table-scroll"><table>
          <thead><tr><th>题号</th><th>题目</th><th>作答</th></tr></thead>
          <tbody>{questionBank.questions.map(question => <tr key={question.id}>
            <td>{question.id}</td><td>{question.text}</td><td>{record.answers[question.id] ?? '缺失'}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
    </div>}
  </section>
}
