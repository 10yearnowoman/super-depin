import { advisorInput, advisorInstruction, planningService } from '../../shared/advisor-context.mjs'
import { buildMeta } from '../_generated/build-meta'
import { parseContext, salesResult, explainSales } from '../../shared/sales.mjs'
import type { PagesFunction } from '../types'
import { requirePreview, rateLimit } from '../_lib/access'
import { generateAgent, modelFor, ProviderError } from '../_lib/agent-engine'
import { annotateCatalog, loadWorkbenchCatalog } from '../_lib/sales-catalog'
import { json, methodNotAllowed, options, originError, readJson, requestId, safeError, sameOrigin, textField } from '../_lib/http'
import { knowledgeFor } from '../_lib/runtime'
import { isAction, isMode } from '../_lib/schema'

const MAX_BODY_BYTES = 1_000_000

function cleanForm(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请求格式不正确。')
  const form = value as Record<string, unknown>
  return {
    salesContext: parseContext(form.salesContext),
    studentMessage: textField(form.studentMessage, 20_000, '学生原话'),
    previousChat: textField(form.previousChat, 30_000, '前文聊天'),
    background: textField(form.background, 20_000, '学生背景'),
    teacherNotes: textField(form.teacherNotes, 20_000, '老师备注'),
    product: textField(form.product, 200, '产品'),
    firstInquiry: form.firstInquiry === true,
    explicitPriceFollowup: form.explicitPriceFollowup === true,
    nextStep: textField(form.nextStep, 2_000, '下一步'),
    basicSituation: textField(form.basicSituation, 20_000, '学生基本情况'),
    resumeText: textField(form.resumeText, 30_000, '简历文字'),
    goal: textField(form.goal, 5_000, '学生目标'),
    concern: textField(form.concern, 10_000, '当前困惑'),
    duration: textField(form.duration, 20, '沟通时长'),
    focus: textField(form.focus, 5_000, '分析重点'),
    school: textField(form.school, 200, '学校'),
    major: textField(form.major, 200, '专业'),
    grade: textField(form.grade, 80, '年级'),
    city: textField(form.city, 80, '城市'),
    direction: textField(form.direction, 500, '意向方向'),
    experience: textField(form.experience, 4_000, '经历'),
    question: textField(form.question, 2_000, '关注问题'),
    scores: cleanScores(form.scores),
  }
}

const SCORE_KEYS = {
  RIASEC: ['R', 'I', 'A', 'S', 'E', 'C'],
  BIG5: ['E', 'A', 'C', 'N', 'O'],
  VALUES: ['TF', 'GM', 'AU', 'SE', 'EC', 'SV', 'CH', 'LS'],
}

function cleanScores(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const source = value as Record<string, unknown>
  const scores: Record<string, Record<string, number>> = {}
  for (const [section, keys] of Object.entries(SCORE_KEYS)) {
    const row = source[section]
    if (!row || typeof row !== 'object' || Array.isArray(row)) return undefined
    const record = row as Record<string, unknown>
    scores[section] = {}
    for (const key of keys) {
      const score = record[key]
      if (typeof score !== 'number' || !Number.isFinite(score)) return undefined
      scores[section][key] = score
    }
  }
  return scores
}

export const onRequest: PagesFunction = async (context) => {
  if (context.request.method === 'OPTIONS') return options(context)
  if (context.request.method !== 'POST') return methodNotAllowed(context)
  if (!sameOrigin(context.request, context.env)) return originError(context)

  const previewError = await requirePreview(context)
  if (previewError) return previewError
  const limited = rateLimit(context)
  if (limited) return limited

  const id = requestId()
  const started = Date.now()
  let modelCallMade = false
  try {
    const body = await readJson(context.request, MAX_BODY_BYTES)
    if (!isMode(body.mode)) throw new Error('任务模式不正确。')
    const action = body.action === undefined ? 'reanalyze' : body.action
    if (!isAction(action)) throw new Error('生成操作不正确。')
    const form = cleanForm(body.form)
    const snapshot = action === 'reanalyze' ? undefined : body.snapshot
    const knowledge = await knowledgeFor(body.mode, form)
    let modelError: string | null = null
    let generated: {result:Record<string,unknown>;demoMode:boolean}
    if (body.mode === 'career_script') {
      generated = await generateAgent(body.mode, form, action, snapshot, context.env, knowledge.text)
      modelCallMade = generated.demoMode === false
      generated.result.execution_mode = generated.demoMode ? 'demo' : 'real_model'
    } else {
      const catalog = await loadWorkbenchCatalog(context.env)
      const decision = annotateCatalog(salesResult(body.mode, form, catalog.jobs, action, snapshot as Parameters<typeof salesResult>[4], catalog.templates), catalog)
      const rules = body.mode === 'product_consultation' ? planningService(form, knowledge, decision) : decision
      generated = { result: rules, demoMode: false }
      if (action === 'reanalyze' && context.env.DEEPSEEK_API_KEY?.trim()) {
        try {
          const mode = body.mode
          const instruction = advisorInstruction(mode, form, knowledge)
          generated = { result: await explainSales(rules, async brain => {
            const explanation = await generateAgent(mode, advisorInput(mode, brain, form.studentMessage), 'reanalyze', undefined, context.env, instruction)
            return String(explanation.result.recommended_reply)
          }), demoMode: false }
          modelCallMade = true
        } catch (error) {
          modelCallMade = false
          modelError = error instanceof ProviderError ? error.errorType : 'model_explanation_failed'
        }
      }
    }
    console.info(JSON.stringify({ request_id: id, provider_status: modelCallMade ? 200 : null, provider_error_code: modelError, model: modelFor(context.env), duration_ms: Date.now() - started, model_call_made: modelCallMade }))
    return json(context.request, context.env, 200, { ...generated.result, knowledge_version: buildMeta.versions[body.mode], demo_mode: generated.demoMode, model_call_made: modelCallMade, ...(modelError ? { model_error: modelError } : {}), request_id: id })
  } catch (error) {
    const providerError = error instanceof ProviderError ? error : null
    console.error(JSON.stringify({ request_id: id, provider_status: providerError?.providerStatus ?? null, provider_error_code: providerError?.providerErrorCode ?? null, model: modelFor(context.env), duration_ms: Date.now() - started, model_call_made: false }))
    if (providerError) return json(context.request, context.env, providerError.providerStatus && providerError.providerStatus >= 400 ? providerError.providerStatus : 502, { error: providerError.message, error_type: providerError.errorType, provider_status: providerError.providerStatus, provider_error_code: providerError.providerErrorCode, model_call_made: false, request_id: id })
    return json(context.request, context.env, 400, { error: safeError(error, '生成失败，请稍后重试。'), model_call_made: modelCallMade, request_id: id })
  }
}
