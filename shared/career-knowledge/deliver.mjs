import { buildCareerScript, refineScript, scriptHeadings } from './script.mjs'
import { evaluateDelivery } from './quality.mjs'
import { profileFromForm, runProbes } from './probes.mjs'

export function deliverCareer(form = {}, action = "reanalyze", previous = "") {
  const profile = profileFromForm(form)
  const probe = runProbes(profile)
  const recommended = previous && ['warmer','professional','shorter'].includes(action)
    ? refineScript(previous, action) : buildCareerScript(profile, probe)
  const quality = evaluateDelivery(recommended, probe, profile)
  const gateFailed = quality.gates.some(entry => entry.result !== '通过')
  const gaps = probe.logs.flatMap(log => log.gaps)
  return {
    task_mode: 'career_script',
    execution_path: 'no_api_key_deterministic',
    internal_analysis: {
      student_type: '职业规划咨询对象',
      current_stage: `${profile.duration} 分钟九环节`,
      core_need: profile.question || profile.concern || '明确核心问题、证据缺口和行动顺序',
      missing_information: gaps.slice(0, 12),
      risk_flags: ['本模式零销售，结尾不得连接任何公司产品'],
      reply_goal: '按九环节完成判断，并留下可执行的下一步',
      manual_review_required: true,
      manual_review_reason: gateFailed
        ? '合规门禁有未通过项，需人工复核后再交付。'
        : '中文表达自然度需人工复核；程序不代为放行。',
      product_fit: '',
      quote_status: '',
      service_scope: '',
      key_limits: ['不把测评解释成能力或录用', '不补造探头没有返回的职业'],
    },
    recommended_reply: recommended,
    facts_used: [
      `决策问题：${probe.decision}`,
      ...probe.logs.map(log => `${log.name}探头：${log.status}`),
      '职业规划模式：零销售',
    ].slice(0, 20),
    uncertain_items: gaps.filter(gap => gap.includes('未知') || gap.includes('未检索到') || gap.includes('失败')).slice(0, 12),
    probe_log: probe.logs,
    probe_decision: probe.decision,
    quality_review: quality,
  }
}

export { profileFromForm, runProbes }

const fields = ['basicSituation','resumeText','goal','concern','teacherNotes','duration','focus','school','major','grade','city','direction','experience','question','scores']
export function careerForm(form) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(form,key)).map(key => [key, form[key]]))
}
export function careerInstruction(form, action) {
  const titles = scriptHeadings(form.duration).join(' ')
  return '请用自然中文给顾问写可以直接对学生说的话。逐字使用以下九个标题，每段单独换行：' + titles +
    '。第六段要逐一比较学生提到的方向，结合任务、取舍、试做与职业记录编码；未命中明确写未检索到。第八段给出这周能做的任务和下周复盘方法。' +
    '仅依据当前资料和报告。若提供原稿，保留事实和全部环节。本次操作：' +
    ({shorter:'逐段精简', warmer:'更亲和',professional:'更专业',regenerate:'重写'}[action] || '生成逐字稿')
}
