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
  const task = card.tasks[0] ? `来源任务摘录：${card.tasks[0]}` : '来源任务：这条记录没有任务原文。'
  const related = card.related.length ? `来源相关职业标题：${card.related.map(item => item.title).join('；')}。` : '来源没有写入相关职业标题。'
  const zone = card.job_zone ? `Job Zone ${card.job_zone}${card.job_zone_name ? `（${card.job_zone_name}）` : ''}。` : 'Job Zone：未提供。'
  const letters = card.interest_high_points ? `美国资料里的兴趣高点字母是 ${card.interest_high_points}，只描述该职业在美国数据中的高点，不是学生的匹配分。` : '美国资料没有写入兴趣高点字母。'
  return `${card.code} ${card.title}。${task}${letters}${zone}${related}以上均为美国参考，不是中国招聘、薪资或录取事实。`
}

function fieldLabel(field) {
  return { major: '专业', direction: '目标', experience: '经历' }[field] || field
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
  })
  const interestLeaders = highest(scores.RIASEC, RIASEC_ORDER)
  const valueLeaders = highest(scores.VALUES, VALUE_ORDER)
  const big5Leaders = highest(scores.BIG5, BIG5_ORDER)
  const version = input.result.version || '未标明'
  const rCode = input.result.r_code || ''
  const majorHit = retrieval.major

  const background = [
    `${blank(profile.name)}，学校 ${blank(profile.school)}，专业「${blank(profile.major)}」。`,
    majorHit ? `该名称能追溯到已入库本科专业目录 ${majorHit.code} ${majorHit.name}。目录只核对身份，不决定职业。` : '该专业名称没有在已入库的 852 条本科专业目录中命中，专业身份记为未检索到，不另编代码。',
    `年级 ${blank(profile.grade)}，城市 ${blank(profile.city)}。`,
    `学生写下的目标：${blank(profile.direction)}。`,
    `学生写下的经历：${blank(profile.experience)}。`,
    `学生写下的关注：${blank(profile.question)}。`,
    `题库版本 ${version}。未填写的课程、证书、作品、城市限制和招聘资格保持未知，不补造。`,
  ].join('')

  const holland = [
    `六维分数：${listScores(scores.RIASEC, RIASEC_ORDER, RIASEC)}。`,
    interestLeaders.length > 1
      ? `${interestLeaders.map(key => RIASEC[key]).join('、')} 同分并列。程序字段 r_code 为 ${rCode || '空'}，字母顺序来自维度表，不表示第一名，也不用来推荐职业。`
      : `作答里更高的是${RIASEC[interestLeaders[0]]}（${scores.RIASEC[interestLeaders[0]]}），对应的活动是${RIASEC_ACTIVITY[interestLeaders[0]]}。程序字段 r_code 为 ${rCode || '空'}，报告不按前三字母推荐职业。`,
    `其余维度仍然保留：${RIASEC_ORDER.map(key => `${RIASEC[key]}偏向${RIASEC_ACTIVITY[key]}`).join('；')}。`,
    '低分不表示不能做该类活动，高分也不表示已经具备能力。',
  ].join('')

  const personality = [
    `五维分数：${listScores(scores.BIG5, BIG5_ORDER, BIG5)}。`,
    big5Leaders.length > 1
      ? `${big5Leaders.map(key => BIG5[key]).join('、')} 同分并列，不把其中一维当成更能决定工作的因素。`
      : `作答里更高的是${BIG5[big5Leaders[0]]}（${scores.BIG5[big5Leaders[0]]}）。这描述的是自评的行为倾向，不是技能。`,
    `情绪敏感性是 ${scores.BIG5.N}。它只表示自评是否更容易感到压力，不是心理诊断，也不能用来淘汰职业。`,
    '讨论工作方式时要落到具体情境，例如协作或独立、计划或变化、反馈的频率。这些分数不代表录用资格。',
  ].join('')

  const values = [
    `八维分数：${listScores(scores.VALUES, VALUE_ORDER, VALUES)}。`,
    valueLeaders.length > 1
      ? `${valueLeaders.map(key => VALUES[key]).join('、')} 同分并列。取舍要靠学生自己的选择，不按程序里的 top_values 顺序宣布优先级。`
      : `作答里更突出的是${VALUES[valueLeaders[0]]}（${scores.VALUES[valueLeaders[0]]}）。这是当前对工作条件的偏好，不是已经形成的稳定职业锚。`,
    interestLeaders.includes('A') && valueLeaders.includes('SE')
      ? '艺术型兴趣和安全稳定价值同时处在各自模块的高分里。兴趣说的是想做的活动，价值说的是想要的条件，两边都保留，不互相抵消，也不据此删除职业。'
      : '如果兴趣里的活动与价值里的条件彼此掣肘，报告把两边并列写出，不合成一个赢家。',
  ].join('')

  const skillNames = [...new Set(retrieval.groups.flatMap(group => group.occupations.flatMap(card => card.skills)))].slice(0, 8)
  const reality = [
    `专业「${blank(profile.major)}」和经历「${blank(profile.experience)}」是两条独立事实。`,
    profile.experience?.trim()
      ? '经历只采用学生已经写下的内容，不把没写的课程、证书、作品或实习补成已有证据。'
      : '经历未填写，因此不能判断已有技能证明。',
    skillNames.length
      ? `下面这些技能名称来自已检索到的 O*NET 31.0 记录，是美国职业的技能摘录，不是这个学生的能力，也不是中国岗位资格：${skillNames.join('、')}。`
      : '技能与知识要求：未检索到可引用的 O*NET 记录，不编造技能清单。',
    '现实条件里，城市、时间、资格和招聘是否开放都没有进入本知识库。缺这些材料时标为未知。',
  ].join('')

  const directionParts = ['候选方向只来自专业目录用语、学生原文和 O*NET 31.0 职业标题的字段对应。兴趣字母、人格分数和价值分数不参加检索，也不做加权。']
  if (!retrieval.groups.length) {
    directionParts.push('按专业、目标和经历都没有对上职业标题。未检索到。不补造中国岗位或企业。')
  } else {
    for (const group of retrieval.groups) {
      const words = group.evidence.map(item => item.zh ? `「${item.zh}」→ 标题中的 ${item.en}` : `原文拉丁词 ${item.en}`).join('；')
      directionParts.push(`${fieldLabel(group.field)}文本中的可追溯依据：${words}。`)
      if (group.truncated) directionParts.push('命中数量超过一次可展示的范围，这里按 O*NET-SOC 编码顺序摘录，不按分数排序。')
      for (const card of group.occupations) directionParts.push(occupationSentence(card))
    }
  }
  if (retrieval.missed_fields?.length) {
    directionParts.push(`未命中字段：${retrieval.missed_fields.map(fieldLabel).join('、')}。状态是未检索到。`)
  }
  directionParts.push(`兴趣上更需要讨论的活动是${interestLeaders.map(key => `${RIASEC[key]}（${RIASEC_ACTIVITY[key]}）`).join('、')}。`)
  directionParts.push(`价值上更需要讨论的条件是${valueLeaders.map(key => VALUES[key]).join('、')}。`)
  directionParts.push('若检索到的职业标题和这些活动或条件不是同一件事，两件事并列写出，不用一个分数取消另一个。')
  const direction = directionParts.join('')

  const pathCards = retrieval.groups.flatMap(group => group.occupations).slice(0, 4)
  const path = pathCards.length
    ? `发展路径参考只引用上面已检索职业在 O*NET 31.0 中的相关职业标题和 Job Zone。${pathCards.map(card => `${card.title}：${card.related.length ? card.related.map(item => item.title).join('、') : '没有相关职业标题'}。${card.job_zone ? `准备水平分组是 Job Zone ${card.job_zone}` : '没有 Job Zone'}`).join(' ')}这些标题描述美国职业之间的资料关系，不是中国的晋升通道，也不是录取路径。`
    : '发展路径：未检索到可引用的 O*NET 相关职业。不把专业名称改写成一条国内晋升路线。'

  const action = [
    profile.experience?.trim()
      ? `近期：把已写下的经历「${profile.experience.trim().slice(0, 80)}」拆成本人实际做的动作、结果和能给别人看的材料，再对照上面某一条来源任务，标出哪些对得上、哪些还不知道。`
      : `近期：围绕专业「${blank(profile.major)}」完成一个可以展示过程的小作品或课程作业记录。没有这个材料之前，不判断能力缺口。`,
    `中期：单独核对城市、时间、资格和目标「${blank(profile.direction)}」。知识库没有中国招聘启事，这些条件未核实。`,
    `分阶段复盘时同时看${interestLeaders.map(key => RIASEC[key]).join('、')}和${valueLeaders.map(key => VALUES[key]).join('、')}。兴趣与价值如果冲突，就继续并列讨论，不合成总分，也不改成录用结论。`,
  ].join('')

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
