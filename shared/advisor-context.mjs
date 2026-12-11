import { guardReply } from './writer.mjs'
import { professionalContext } from '../knowledge-base/career/03-roles/match.mjs'
import { profileFor } from './runtime-knowledge-manifest.mjs'
import { explanationInstruction } from './sales.mjs'

// Only editorial examples enter the system prompt. Student-supplied text stays in user data.
export function advisorInput(mode, brain, studentMessage) {
  if (mode === 'product_consultation') return {verified_sales_brain:brain, studentMessage}
  const {verified_facts, customer_core_need, missing_information, next_best_question} = brain
  return {studentMessage, student_context:{verified_facts, customer_core_need, missing_information, next_best_question}}
}

export function advisorInstruction(mode, form, knowledge) {
  const profile = profileFor(mode, form)
  const {field, industry, roles} = professionalContext(profile)
  const examples = roles.slice(0, 2).map(({title, work}) => ({title, work}))
  const professional = examples.length ? JSON.stringify({field, industry, examples}) : ''
  const task = mode === 'student_reply'
    ? '只向老师解释学生的困惑和当前追问的理由。把内部说明写到 recommended_reply。'
    : explanationInstruction
  return [knowledge.text, professional && '通用岗位示例，仅用于解释工作内容。' + professional, task].filter(Boolean).join('\n')
}

// Job prices remain under the existing sales policy. This fixed service has a separate published fee.
export function planningService(form, knowledge, result) {
  const message = String(form.studentMessage || '')
  if (form.salesContext?.selected_job_id || /退款|售后|实习|岗位|退费|赠送|取消|优惠/.test(message)) return result
  const service = knowledge.text.match(/^## P03 完整职业规划\s+^- 价格：(\d+) 元。\s+^- 交付：([^\n]+)/m)
  if (!service) return result
  const amount = Number(service[1])
  const compact = message.replace(/\s/g, '')
  const namesFee = compact.includes(amount + '元职业规划') || compact.includes(amount + '职业规划')
  const unspecified = !form.product || form.product === '尚未确定'
  const explicit = form.product === '完整职业规划' || (unspecified && (compact.includes('完整职业规划') || namesFee))
  if (!explicit || !(namesFee || /多少钱|费用|价格|收费|包括|包含|内容|交付|服务/.test(message))) return result
  const reply = guardReply(`完整职业规划的费用是${amount}元，包括${service[2]}`, {facts:{prices:[{amount}]}})
  return {
    ...result,
    recommended_reply: reply,
    facts_used: [...result.facts_used, reply],
    internal_analysis: {...result.internal_analysis, quote_status:'完整职业规划公开服务费', reply_goal:'说明规划内容和费用'},
  }
}
