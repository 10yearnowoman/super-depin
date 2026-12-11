import { buildCareerScript, refineScript } from './script.mjs'
import { profileFromForm } from './profile.mjs'

export function deliverCareer(form = {}, action = 'reanalyze', previous = '') {
  const profile = profileFromForm(form)
  const refine = previous && ['warmer','professional','shorter'].includes(action)
  return {
    task_mode: 'career_script',
    execution_path: 'no_api_key_deterministic',
    internal_analysis: { current_stage: profile.duration + ' 分钟面谈', core_need: profile.question || profile.direction },
    recommended_reply: refine ? refineScript(previous, action) : buildCareerScript(profile),
    coach: profile.duration + ' 分钟含学生回答。' + (profile.scores ? '测评聊五分钟左右。' : '') +
      '让学生先讲。遇到分支时，挑贴近他回答的那句接着问。',
    facts_used: [], uncertain_items: [],
  }
}

const fields = ['basicSituation','resumeText','goal','concern','teacherNotes','duration','focus','school','major','grade','city','direction','experience','question','scores','includeMaterials']
export function careerForm(form) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(form,key)).map(key => [key, form[key]]))
}

export function careerInstruction(form, action) {
  const task = { shorter:'精简老师的话，保留关键问题和行动', warmer:'像熟悉的老师一样自然地说', professional:'更直接地讲清取舍及原因', regenerate:'换一个切入点重写' }[action] || '写一份老师可以直接念的面谈稿'
  const materials = form.includeMaterials ? `
同一轮另写两份给学生看的材料，放在 JSON 的 materials 字段内。focus 里是老师手改过的章节，其他材料和这些改动保持一致。
JSON 结构示例 {"recommended_reply":"口播全文","coach":"老师备忘","materials":{"report":{"holland":"兴趣","big5":"做事方式","values":"取舍","reality":"经历","directions":"方向","path":"路径","actions":"计划"},"slides":[{"title":"标题","body":"正文"}]}}
report 是 PDF 章节对象，holland、big5、values 各用几句解释跟学生经历的联系，分数会自动排版。reality 写已有经验和差距，directions 写具体岗位的工作内容与建议，path 写怎么从现在走到目标，actions 写本周做什么、何时回看。各字段都是连贯的中文段落。
slides 是腾讯会议演示页数组，每项有 title 和 body 两个字符串。建议 8 到 10 页，标题点明这页要讨论的问题或判断，正文两三行，换行分隔。用一页聊测评，其余谈经历、选项、代价、下一步。用演示语言独立撰写，和报告、口播建议一致。三份材料都面向学生，私下的提醒放在 coach。` : ''
  return `只返回 JSON 对象。recommended_reply 是老师的中文口播稿，另用 coach 字符串写给老师的简短备忘。用空行分隔对话，按需要使用“如果他说……”提示分支，省去计时标题。给足老师可以自然接下去的具体话，学生的不同回答应当能改变建议。面谈约 ${form.duration === '25' ? 25 : 30} 分钟，包含问答。${task}。${materials}`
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
