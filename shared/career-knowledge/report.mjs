import { comparisonText } from './script.mjs'
import { retrieveCareer } from './retrieve.mjs'
import { runProbes } from './probes.mjs'

const RIASEC_ORDER = ['R', 'I', 'A', 'S', 'E', 'C']
const BIG5_ORDER = ['E', 'A', 'C', 'N', 'O']
const VALUE_ORDER = ['TF', 'GM', 'AU', 'SE', 'EC', 'SV', 'CH', 'LS']
const RIASEC = { R: '现实型', I: '研究型', A: '艺术型', S: '社会型', E: '企业型', C: '常规型' }
const RIASEC_ACTIVITY = {
  R: '动手操作、设备或现场实践',
  I: '分析、查证和解决复杂问题',
  A: '创作、设计和开放表达',
  S: '协助、讲解和服务他人',
  E: '推动、协调和影响他人',
  C: '整理、核对和按规则执行',
}
const BIG5 = { E: '外向性', A: '宜人性', C: '尽责性', N: '情绪敏感性', O: '开放性' }
const VALUES = { TF: '技术职能', GM: '综合管理', AU: '自主独立', SE: '安全稳定', EC: '创业创造', SV: '服务奉献', CH: '纯粹挑战', LS: '生活方式' }

function highest(scores, order) {
  const max = Math.max(...order.map(key => scores[key]))
  return order.filter(key => scores[key] === max)
}

function listScores(scores, order, labels) {
  return order.map(key => `${labels[key]} ${scores[key]}`).join('、')
}

function blank(value) {
  const text = String(value || '').trim()
  return text || '未填写'
}

function occupationSentence(card) {
  return [card.title + '（' + card.code + '）', card.tasks[0] || '任务未检索到'].join('\n')
}

export function buildCareerReport(input) {
  const profile = input?.profile || {}
  const scores = input?.result?.scores
  if (!scores?.RIASEC || !scores?.BIG5 || !scores?.VALUES) throw new Error('career_report_scores_missing')
  for (const [section, order] of [['RIASEC', RIASEC_ORDER], ['BIG5', BIG5_ORDER], ['VALUES', VALUE_ORDER]]) {
    if (order.some(key => typeof scores[section][key] !== 'number')) throw new Error('career_report_scores_missing')
  }
  const retrieval = retrieveCareer({
    major: profile.major || '',
    direction: profile.direction || '',
    experience: profile.experience || '',
    question: profile.question || '',
  })
  const interestLeaders = highest(scores.RIASEC, RIASEC_ORDER)
  const valueLeaders = highest(scores.VALUES, VALUE_ORDER)
  const big5Leaders = highest(scores.BIG5, BIG5_ORDER)
  const majorHit = retrieval.major

  const background = [
    [profile.name, profile.school, profile.major, profile.grade, profile.city].filter(Boolean).join(' · '),
    majorHit ? `本科专业目录　${majorHit.name}（${majorHit.code}）` : '本科专业目录未检索到该名称',
    `当前问题　${blank(profile.question)}`,
    `意向方向　${blank(profile.direction)}`,
    `相关经历　${blank(profile.experience)}`,
  ].join('\n')

  const interests = interestLeaders.map(key => RIASEC[key]).join('、')
  const priorities = valueLeaders.map(key => VALUES[key]).join('、')
  const holland = [
    listScores(scores.RIASEC, RIASEC_ORDER, RIASEC),
    interestLeaders.length > 1
      ? `${interests}同分并列。排列顺序不表示第一名。`
      : `${interests}最突出，偏好的活动包括${RIASEC_ACTIVITY[interestLeaders[0]]}。`,
    '想一想，最近有什么事让你愿意多花一个小时？把你喜欢做的环节和已经做得熟练的环节分别写下来。',
  ].join('\n')

  const personality = [
    listScores(scores.BIG5, BIG5_ORDER, BIG5),
    big5Leaders.length > 1
      ? `${big5Leaders.map(key => BIG5[key]).join('、')}同分并列。`
      : `自评中比较突出的是${BIG5[big5Leaders[0]]}。`,
    '回想最近一次小组项目。哪些任务你想独立完成，哪些环节你希望随时得到反馈？',
    '情绪敏感性反映自己感受到的压力，不用于诊断，也不能用来淘汰职业。',
  ].join('\n')

  const values = [
    listScores(scores.VALUES, VALUE_ORDER, VALUES),
    valueLeaders.length > 1 ? `${priorities}同分并列。要是只能保留其中一项，你会选什么？`
      : `你目前更重视${priorities}。上一次它影响你做选择是什么时候？`,
    interestLeaders.includes('A') && valueLeaders.includes('SE')
      ? '艺术型兴趣和安全稳定的需求可以同时存在，二者不互相抵消。可以尝试在固定节奏下完成一次创作，看看这种安排是否舒服。'
      : '把一份工作里吸引你的任务和你在意的工作条件分开列出，找出两者都能满足的场景。',
  ].join('\n')

  const pathCards = [...new Map(retrieval.groups.flatMap(group => group.occupations).map(card => [card.code, card])).values()]
  const skillNames = [...new Set(pathCards.flatMap(card => card.skills))].slice(0, 4)
  const reality = [
    profile.experience?.trim()
      ? `从「${profile.experience.trim().slice(0, 80)}」里选一个你亲手解决的问题。你当时做了什么，留下了什么成果？`
      : '还没有填写相关经历。可以先从一次课程作业或社团活动中找例子。',
    skillNames.length ? `美国 O*NET 资料中提到的技能包括 ${skillNames.join('、')}。可以用作品核对哪些已经练过。`
      : '未检索到可参考的技能记录，建议和从业者核实日常任务。',
    `还需要确认${profile.city ? profile.city : '目标城市'}的岗位要求，以及你可以投入的时间。`,
  ].join('\n')

  const directionParts = ['以下任务参考美国 O*NET 31.0，测评分数不参加检索。']
  if (retrieval.comparison.length) directionParts.push(comparisonText(retrieval.comparison))
  else if (!pathCards.length) directionParts.push('未检索到对应的职业任务。先补充一项感兴趣的具体工作，再查找方向。')
  else {
    for (const card of pathCards) directionParts.push(occupationSentence(card))
  }
  directionParts.push(`结合${interests}的活动偏好与${priorities}的工作条件，你最想先体验哪项任务？`)
  const direction = directionParts.join('\n')

  const path = [
    '先跟一位做过这类工作的人聊一次，了解一周里最常做的任务。选其中一项做出样例，再请对方指出最需要改善的一处。',
    pathCards.length ? pathCards.map(card => [card.title, card.job_zone && 'Job Zone ' + card.job_zone,
      card.related[0] && '可进一步了解 ' + card.related[0].title].filter(Boolean).join(' · ')).join('\n')
      : '相关职业暂未检索到，优先向老师或校友确认入门任务。',
  ].join('\n')

  const action = [
    profile.experience?.trim()
      ? `本周整理「${profile.experience.trim().slice(0, 80)}」的过程和结果，对照一项参考任务，标出可以独立完成的部分。`
      : `本周围绕「${blank(profile.major)}」整理一份作品或课程作业，记录制作过程。`,
    `下周收集两条${profile.direction || '感兴趣方向的'}岗位信息，核对技能要求与工作地点。`,
    '两周后带着作品和反馈复盘。哪一步你愿意再做一次，哪个条件你很难接受？据此决定下一步。',
  ].join('\n')


  const sections = [
    { id: 'background', title: '学生基础情况', body: background },
    { id: 'holland', title: '霍兰德六维', body: holland },
    { id: 'big5', title: '大五五维', body: personality },
    { id: 'values', title: '职业价值八维', body: values },
    { id: 'reality', title: '专业技能经历与现实条件', body: reality },
    { id: 'directions', title: '候选方向及分类讨论', body: direction },
    { id: 'path', title: '发展路径', body: path },
    { id: 'actions', title: '分阶段行动', body: action },
  ]
  const probe = runProbes({
    major: profile.major || '',
    direction: profile.direction || '',
    experience: profile.experience || '',
    question: profile.question || '',
    city: profile.city || '',
    goal: profile.direction || '',
  })
  const packed = JSON.stringify(sections)
  if (packed.includes('24800') || packed.includes('32800') || packed.includes('99 元') || packed.includes('综合分') || packed.includes('匹配度')) {
    throw new Error('career_report_forbidden_content')
  }
  return {
    version: 'depin-career-report-v1',
    source: 'O*NET 31.0 Database by the U.S. Department of Labor, Employment and Training Administration. Used under CC BY 4.0. O*NET® is a trademark of USDOL/ETA.',
    sections,
    occupation_codes: [...new Set(pathCards.map(card => card.code))],
    probe_log: probe.logs,
    probe_decision: probe.decision,
  }
}
