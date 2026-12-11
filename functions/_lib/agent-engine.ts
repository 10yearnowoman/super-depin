import type { Env } from '../types'
import { careerForm, careerInstruction, deliverCareer, profileFromForm, runProbes } from '../../shared/career-knowledge/deliver.mjs'
import { evaluateDelivery } from '../../shared/career-knowledge/quality.mjs'
import { normalizeResult, type AgentAction, type AgentMode } from './schema'

type Form = Record<string, unknown>

export const DEFAULT_MODEL = 'deepseek-v4-flash'
export const DEFAULT_BASE_URL = 'https://api.deepseek.com'

export type ProviderErrorType = 'bad_request' | 'invalid_api_key' | 'invalid_api_key_format' | 'invalid_base_url' | 'insufficient_balance' | 'rate_limited' | 'service_busy' | 'upstream_error' | 'network_error' | 'timeout' | 'invalid_response'

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly errorType: ProviderErrorType,
    readonly providerStatus: number | null,
    readonly providerErrorCode: string,
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

export function modelFor(env: Pick<Env, 'DEEPSEEK_MODEL'>): string {
  return env.DEEPSEEK_MODEL?.trim() || DEFAULT_MODEL
}

export function baseUrlFor(env: Pick<Env, 'DEEPSEEK_BASE_URL'>): string {
  const configured = env.DEEPSEEK_BASE_URL?.trim()
  if (!configured) return DEFAULT_BASE_URL
  try {
    const url = new URL(configured)
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) throw new Error('invalid')
    return url.origin
  } catch {
    throw new ProviderError('DeepSeek Base URL 配置错误，请使用 https://api.deepseek.com。', 'invalid_base_url', null, 'invalid_base_url')
  }
}

export function apiKeyFor(env: Pick<Env, 'DEEPSEEK_API_KEY'>): string | null {
  const configured = env.DEEPSEEK_API_KEY
  if (!configured) return null
  if (/[\u0000-\u001F\u007F-\u009F]/.test(configured)) {
    throw new ProviderError('DeepSeek API Key 格式错误，请在 Cloudflare Secret 中重新配置。', 'invalid_api_key_format', null, 'invalid_api_key_format')
  }
  return configured.trim() || null
}

function providerMessage(status: number): { message: string; errorType: ProviderErrorType } {
  if (status === 400 || status === 422) return { message: 'DeepSeek 请求参数或格式错误，请检查输入后重试。', errorType: 'bad_request' }
  if (status === 401) return { message: 'DeepSeek API Key 无效，请联系管理员检查 Cloudflare Secret。', errorType: 'invalid_api_key' }
  if (status === 402) return { message: 'DeepSeek API 账户余额不足，请联系管理员处理。', errorType: 'insufficient_balance' }
  if (status === 429) return { message: 'DeepSeek 请求过于频繁，请稍后再试。', errorType: 'rate_limited' }
  if (status === 500 || status === 503) return { message: 'DeepSeek 服务繁忙，请稍后重试。', errorType: 'service_busy' }
  return { message: 'DeepSeek 上游服务返回错误，请稍后重试。', errorType: 'upstream_error' }
}

function safeProviderCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim()
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(code) ? code : null
}

async function readProviderErrorCode(response: Response): Promise<string> {
  const fallback = `http_${response.status}`
  try {
    const text = await response.text()
    if (new TextEncoder().encode(text).byteLength > 64 * 1024) return fallback
    const payload = JSON.parse(text) as { code?: unknown; error?: { code?: unknown } }
    return safeProviderCode(payload.error?.code) || safeProviderCode(payload.code) || fallback
  } catch {
    return fallback
  }
}

function upstreamError(status: number, providerErrorCode: string): ProviderError {
  const mapped = providerMessage(status)
  return new ProviderError(mapped.message, mapped.errorType, status, providerErrorCode)
}

function invalidResponse(code: string, message = 'DeepSeek 返回格式异常，请稍后重试。'): ProviderError {
  return new ProviderError(message, 'invalid_response', null, code)
}

function parseModelJson(content: string): unknown {
  const clean = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    return JSON.parse(clean)
  } catch {
    const start = clean.indexOf('{')
    const end = clean.lastIndexOf('}')
    if (start < 0 || end <= start) throw invalidResponse('invalid_json')
    try {
      return JSON.parse(clean.slice(start, end + 1))
    } catch {
      throw invalidResponse('invalid_json')
    }
  }
}

function refine(snapshot: Record<string, unknown>, action: AgentAction, mode: AgentMode) {
  const copy = structuredClone(snapshot)
  const reply = typeof copy.recommended_reply === 'string' ? copy.recommended_reply : ''
  const prefix = action === 'warmer' ? '我先帮您把重点说得更清楚一些：' : action === 'professional' ? '结合目前材料，专业判断是：' : ''
  copy.recommended_reply = action === 'shorter' ? `${reply.split(/[。！？]/).filter(Boolean).slice(0, 2).join('。')}。` : `${prefix}${reply}`
  return normalizeResult(copy, mode)
}

function mockStudent(form: Form) {
  const hasBackground = typeof form.background === 'string' && form.background.trim().length > 0
  return { task_mode: 'student_reply', internal_analysis: { student_type: hasBackground ? '已有背景待分析' : '信息尚不完整', current_stage: '首次信息收集', core_need: '明确目标与材料证据的对应关系', missing_information: hasBackground ? [] : ['学校、专业、年级/毕业时间、目标方向和时间边界'], risk_flags: [], reply_goal: '收齐会改变判断的关键信息', manual_review_required: false, manual_review_reason: '' }, recommended_reply: hasBackground ? '您好，我先结合您提供的情况做一个初步判断。当前最需要确认的是目标方向和经历证据是否能对应上。您可以先把最想争取的岗位、所在城市和一段最能代表个人贡献的经历补充给我，我再帮您把下一步收得更具体。' : '您好，我先帮您把情况收完整。麻烦您补充学校、专业、年级或毕业时间、目前求职状态、目标城市、目标方向和已有经历，我会先判断当前主要卡在方向、材料还是投递节奏。', facts_used: ['当前任务模式：学生聊天回复'], uncertain_items: hasBackground ? [] : ['学校、专业、年级/毕业时间、目标方向和时间边界'] }
}

function mockProduct(form: Form) {
  const product = typeof form.product === 'string' && form.product ? form.product : '尚未确定'
  const prices: Record<string, string> = { '初步职业规划': '99 元', '中文简历优化': '199 元', '完整职业规划': '299 元', '远程PTA': '24800 元', '远程人事实习': '24800 元', '人事实地实习': '26800 元', '应届生求职陪跑': '32800 元、最长 12 个月', '一对一科研': '待人工确认', '尚未确定': '需要结合具体产品确认' }
  const scopes: Record<string, string> = { '初步职业规划': '轻量方向判断；精确交付清单待确认', '中文简历优化': '中文简历内容重写与版式调整，正常 48 小时以内，合理范围一轮修改', '完整职业规划': '背景/简历分析、约 30 分钟沟通和规划报告', '远程PTA': '线上导师项目；不属于正式企业任职，不提供企业实习证明', '远程人事实习': '远程线上办公；需项目/企业审核，完成并达标后按约定核验实习证明', '人事实地实习': '企业实地办公；需项目/企业审核，完成并达标后按约定核验实习证明', '应届生求职陪跑': '方向与策略、材料、笔面试、岗位申请、辅导及 Offer/入职指导', '一对一科研': '一对一科研项目，具体交付、周期和成果需人工核验', '尚未确定': '需先确认具体产品和交付范围' }
  const manual = product === '一对一科研' || product === '尚未确定'
  const reply = product === '尚未确定' ? '您好，目前需要先确认您具体咨询的是哪一类服务。您可以告诉我是方向规划、中文简历、实习、长期陪跑、全职岗位匹配还是科研，我再按对应的真实价格和交付说明。' : `您好，您咨询的是${product}，当前公开价格口径是${prices[product] ?? '待确认'}。具体还要结合您的背景、目标和项目条件核对交付、审核、周期及限制；这类服务不承诺录取、Offer、入职、证明或推荐信。${manual ? '具体价格或项目内容需要工作人员人工核验后确认。' : ''}`
  return { task_mode: 'product_consultation', internal_analysis: { student_type: '产品咨询者', current_stage: form.explicitPriceFollowup ? '再次明确询价' : '首次产品咨询', core_need: `确认${product}是否适配及其真实交付`, missing_information: form.background ? [] : ['学校、专业、年级/毕业时间、经历和目标'], risk_flags: manual ? ['具体价格或项目需要人工核验'] : [], reply_goal: '说明真实价格、边界和下一步', manual_review_required: manual, manual_review_reason: manual ? '当前价格或项目交付不能由 Agent 最终确认' : '', product_fit: form.background ? '可基于已提供背景做初步适配判断，最终以项目/企业审核为准' : '当前信息不足，暂不能确认适配度', quote_status: manual ? '不能直接最终报价，必须人工核验' : '可以说明公开价格，同时核对交付与限制', service_scope: scopes[product] ?? '待人工核验', key_limits: ['不保证录取、Offer、入职、证明、推荐信或背调'] }, recommended_reply: reply, facts_used: [`产品：${product}`, `公开价格：${prices[product] ?? '待确认'}`, `服务范围：${scopes[product] ?? '待人工核验'}`], uncertain_items: manual ? ['具体报价/项目交付范围'] : [] }
}

function withProbe(raw: Record<string, unknown>, mode: AgentMode) {
  const result = normalizeResult(raw, mode)
  if (mode !== 'career_script') return result
  return { ...result, probe_log: raw.probe_log, quality_review: raw.quality_review, execution_path: raw.execution_path }
}

export async function generateAgent(mode: AgentMode, form: Form, action: AgentAction, snapshot: unknown, env: Env, knowledgeText: string): Promise<{ result: Record<string, unknown>; demoMode: boolean }> {
  if (mode === 'career_script') {
    form = careerForm(form)
    const original = (snapshot as Record<string, unknown> | undefined)?.recommended_reply
    snapshot = typeof original === 'string' ? { recommended_reply: original } : undefined
    knowledgeText += '\n' + careerInstruction(form, action)
  }
  if (mode !== 'career_script' && action !== 'reanalyze' && snapshot && typeof snapshot === 'object') return { result: refine(snapshot as Record<string, unknown>, action, mode), demoMode: true }
  const model = modelFor(env)
  const apiKey = apiKeyFor(env)
  if (!apiKey) {
    const raw = mode === 'career_script' ? deliverCareer(form, action, String((snapshot as Form | undefined)?.recommended_reply || '')) : mode === 'product_consultation' ? mockProduct(form) : mockStudent(form)
    return { result: withProbe(raw, mode), demoMode: true }
  }
  const baseUrl = baseUrlFor(env)
  const careerBoundary = mode === 'career_script' ? '职业名称只能来自用户消息中的 probe_log。状态为 not_found、error 或 skipped 时不得补写该探头没有返回的职业。不得把检索顺序写成适合程度或总分。' : ''
  const prompt = `你是本地求职老师工作台的结构化输出引擎。任务模式：${mode}。严格遵守以下公开知识，只输出一个 JSON 对象，不输出 Markdown 代码围栏。JSON 必须包含以下字段：{"task_mode":"${mode}","internal_analysis":{"student_type":"字符串","current_stage":"字符串","core_need":"字符串","missing_information":["字符串"],"risk_flags":["字符串"],"reply_goal":"字符串","manual_review_required":true,"manual_review_reason":"字符串","product_fit":"字符串","quote_status":"字符串","service_scope":"字符串","key_limits":["字符串"]},"recommended_reply":"字符串","facts_used":["字符串"],"uncertain_items":["字符串"]}。必须提供 internal_analysis 对象和 recommended_reply 字符串；数组没有内容时返回空数组。不得编造学生经历、企业内部信息、录取概率或保证；不得在职业规划逐字稿中销售。${careerBoundary}\n${knowledgeText}`
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), mode === 'career_script' ? 90_000 : 20_000)
  try {
    const probe = mode === 'career_script' ? runProbes(profileFromForm(form)) : null
    const response = await fetch(`${baseUrl}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model, temperature: 0.2, stream: false, thinking: { type: 'disabled' }, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: prompt }, { role: 'user', content: JSON.stringify({ form, probe_log: probe?.logs, snapshot: action === 'reanalyze' ? undefined : snapshot }) }] }), signal: controller.signal })
    if (!response.ok) throw upstreamError(response.status, await readProviderErrorCode(response))
    let data: { choices?: Array<{ message?: { content?: unknown } }> }
    try {
      data = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> }
    } catch {
      throw new ProviderError('DeepSeek 返回格式异常，请稍后重试。', 'invalid_response', null, 'invalid_response')
    }
    const content = data.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) throw invalidResponse('missing_content')
    const parsed = parseModelJson(content)
    try {
      const normalized = normalizeResult(parsed, mode)
      if (!probe) return { result: normalized, demoMode: false }
      const profile = profileFromForm(form)
      return { result: { ...normalized, probe_log: probe.logs, quality_review: evaluateDelivery(String(normalized.recommended_reply), probe, profile), execution_path: 'deepseek' }, demoMode: false }
    } catch {
      throw invalidResponse('schema_mismatch')
    }
  } catch (error) {
    if (error instanceof ProviderError) throw error
    if ((error instanceof DOMException && error.name === 'AbortError') || controller.signal.aborted) {
      throw new ProviderError('DeepSeek 请求超时，请稍后重试。', 'timeout', null, 'timeout')
    }
    throw new ProviderError('无法连接 DeepSeek 服务，请稍后重试。', 'network_error', null, 'network_error')
  } finally {
    clearTimeout(timeout)
  }
}
