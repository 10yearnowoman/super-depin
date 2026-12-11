import { brief } from './brief.mjs'
import { buildCareerScript, refineScript } from './script.mjs'
import { profileFromForm } from './profile.mjs'

export function deliverCareer(form = {}, action = 'reanalyze', previous = '') {
  const profile = profileFromForm(form)
  const refine = previous && ['warmer','professional','shorter'].includes(action)
  return {
    task_mode: 'career_script',
    execution_path: 'no_api_key_deterministic',
    internal_analysis: { current_stage: profile.duration + ' 分钟面谈', core_need: profile.question || profile.direction },
    recommended_reply: refine ? refineScript(previous, action) : buildCareerScript(profile, form),
    coach: profile.duration + ' 分钟含学生回答。' + (profile.scores ? '测评聊五分钟左右。' : '') +
      '让学生先讲。遇到分支时，挑贴近他回答的那句接着问。',
    facts_used: [], uncertain_items: [],
  }
}

const fields = ['basicSituation','resumeText','goal','concern','teacherNotes','duration','focus','school','major','grade','city','direction','experience','question','scores','includeMaterials','segment','context','selection','answer','replies','outline']
export function careerForm(form) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(form,key)).map(key => [key, form[key]]))
}

export function careerInstruction(form, action) {
  const task = { shorter:'精简老师的话，保留关键问题和路径', warmer:'像熟悉的老师一样自然地说', professional:'更直接地讲清取舍及原因', regenerate:'换一个切入点重写' }[action] || '写一份老师可以直接念的面谈稿'
  const materials = form.includeMaterials ? `
同一轮另写两份给学生看的材料，放在 JSON 的 materials 字段内。focus 里是老师手改过的章节，其他材料和这些改动保持一致。
JSON 结构示例 {"recommended_reply":"口播全文","coach":"老师备忘","materials":{"report":{"holland":"兴趣","big5":"做事方式","values":"取舍","reality":"经历","directions":"方向","path":"路径","actions":"计划"},"slides":[{"title":"标题","body":"正文"}]}}
report 是 PDF 章节对象，holland、big5、values 各用几句解释跟学生经历的联系，分数会自动排版。reality 写已有经验和差距，directions 写具体岗位的工作内容与建议，path 写怎么从现在走到目标，actions 写毕业前的时间安排和取舍，不布置任务。各字段都是连贯的中文段落。
slides 是腾讯会议演示页数组，每项有 title 和 body 两个字符串。建议 10 到 14 页，标题点明这页要讨论的问题或判断，正文两三行，换行分隔。用一页聊测评，其余谈经历、选项、代价、下一步。用演示语言独立撰写，和报告、口播建议一致。按完整会谈准备报告和幻灯片，学生偏好未明时平行展示选择和条件。三份材料都面向学生，私下的提醒放在 coach。` : ''
  const short = form.duration === '25'
  const prep = brief(profileFromForm(form))
  const {roles,field,stage,routes,examples,questions} = prep
  // A city can select a relevant example, but custom student text belongs only in the user message.
  const tradeoff = '按学生想去的地区比较固定工资、提成到账、房租、通勤、忙季和跳槽空间。'
  const followups = questions?.slice(0,2)
  const handbook = questions ? [
    '把以下岗位当作备课选项。尊重学生的明确目标与排除项，跨专业时可以换掉全部示例。先问想过什么生活，讲完同一件事里不同岗位各交什么，再问哪一段想多听、哪种累能承受。不要凭专业或测评分数替学生排序。',
    '把从业者的一天、面试官会追问的细节、老师的判断串成一段对话。建议要直说理由、代价、上限、裁员风险与转岗缺口。三五年后的责任倒推第一份工作再到实习，解释实习能学哪段本事，不布置验证或打卡任务。',
    '学生没说过的话用如果开头。意见改变时换一套建议和结尾。家人要稳定、本人喜欢教学是两个不同问题。薪资与学历只作具体单位、地区和岗位的历史样本，比较到手收入要分清固定部分与浮动部分。假设账目明说是假设，不能当作当地行情、当前汇率或学生个人信息。',
    '现场追问是老师可选的接话范例，按学生经历重写，不复述样例人设。报告和幻灯片不用老师备忘、原始链接、面试官口吻或假设学生已经选定。'
  ].join('\n') : ''
  const agenda = short ? '开场与目标3、测评5、岗位与偏好8、比较与倒推7、收尾2' : '开场与目标4、测评5、岗位与偏好10、现实取舍4、条件建议与倒推4、收尾3'
  const part = {
    opening: `只写开场、目标和测评（含备选问答约${short?'1700–2300':'2200–3000'}字）。停在引出岗位的过渡句。coach 写完整会谈的备课笔记，包含学生矛盾、行业门槛、意外方向、两个尖锐追问和具体答法。`,
    roles: `只接着 context 写岗位讲解、偏好追问（含备选话术约${short?'2300–3100':'3200–4500'}字）。对齐 outline，讲两到三种不同日常，至少一种容易被忽略的入口。讲细新人经手的业务，不重复测评，不抢先排序。停下来问他喜欢什么、为什么。含都没兴趣、说不出来的接法。`,
    paths: `只接着 context 写条件建议、倒推与收尾（含不同回答的分支约${short?'1500–2300':'2000–3400'}字）。不同偏好给不同结论和理由，具体到第一份工作、三五年后的职责和最相关的升学或就业取舍。`,
    continue: '从已讲过的 context 末尾接话。answer 是学生刚说的原话，replies 是之前的回答。按他的原意调整方向，推翻不合适的假设，只写剩余会谈至结束。不要重述前文或把私下笔记念出来。',
    rewrite: '只写替代 selection 的新段落，参考 context 衔接前后文，保持同样篇幅，不输出其他部分。',
  }[form.segment]
  return `只返回 JSON 对象。recommended_reply 是可直接念的中文口播，coach 是老师私下备课笔记。空行分段，用“如果他说……”提示分支，省去计时标题。全程约${short?25:30}分钟含问答，参考分钟分配为${agenda}。学生沉默时有完整的示范和补充讲解，回答积极时跳过备选话术。不要重复凑字。
${handbook}
备课参考为通用情境示例，按学生专业细分、实际方向和经历改写，跨专业或不贴切时另选具体岗位。${JSON.stringify({field,stage,roles,routes,examples,tradeoff,followups})}
本次口播范围为${part || task+'。完整稿含备选约'+(short?'5500–7700':'7400–10900')+'字，精简或润色时按老师要求调整。'}${materials}`
}

// Only retry transport/response errors before writing the draft.
export async function requestConsultation(request) {
  try { return await request() }
  catch (error) {
    if (!['network_error','upstream_error','service_busy','invalid_response'].includes(error.errorType)
      && !(error instanceof SyntaxError)) throw error
    return request()
  }
}
