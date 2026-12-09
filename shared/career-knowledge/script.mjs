import { profileFromForm } from './probes.mjs'

export const CLOCKS = {
  30: [
    ['0', '3', '开场与学生情况分析'],
    ['3', '5', '霍兰德'],
    ['5', '7', '大五'],
    ['7', '9', '职业锚'],
    ['9', '11', '三量表交叉'],
    ['11', '18', '候选方向及取舍'],
    ['18', '25', '个性化发展规划'],
    ['25', '29', '分阶段行动'],
    ['29', '30', '咨询总结'],
  ],
  25: [
    ['0', '3', '开场与学生情况分析'],
    ['3', '4.5', '霍兰德'],
    ['4.5', '6', '大五'],
    ['6', '7.5', '职业锚'],
    ['7.5', '9', '三量表交叉'],
    ['9', '15', '候选方向及取舍'],
    ['15', '21', '个性化发展规划'],
    ['21', '24', '分阶段行动'],
    ['24', '25', '咨询总结'],
  ],
}

const RIASEC = { R: '现实型', I: '研究型', A: '艺术型', S: '社会型', E: '企业型', C: '常规型' }
const ACTIVITY = {
  R: '动手操作、设备或现场实践',
  I: '分析、查证和解决复杂问题',
  A: '创作、设计和开放表达',
  S: '协助、讲解和服务他人',
  E: '推动、协调和影响他人',
  C: '整理、核对和按规则执行',
}
const BIG5 = { E: '外向性', A: '宜人性', C: '尽责性', N: '情绪敏感性', O: '开放性' }
const BIG5_NOTE = {
  E: '更习惯对外互动的环境',
  A: '更习惯配合与体谅的环境',
  C: '更习惯计划清楚的环境',
  N: '压力下的自我感受更明显，这不是诊断',
  O: '更习惯需要尝试新做法的环境',
}
const VALUES = { TF: '技术职能', GM: '综合管理', AU: '自主独立', SE: '安全稳定', EC: '创业创造', SV: '服务奉献', CH: '纯粹挑战', LS: '生活方式' }
const ORDER = {
  RIASEC: ['R', 'I', 'A', 'S', 'E', 'C'],
  BIG5: ['E', 'A', 'C', 'N', 'O'],
  VALUES: ['TF', 'GM', 'AU', 'SE', 'EC', 'SV', 'CH', 'LS'],
}
const DECISION_ZH = {
  compare: '要在已说出的方向之间做取舍',
  skill: '要判断该先积累哪一类技能证据',
  path: '要看专业之后可以怎么分段走',
  constraint: '要在已说出的现实限制里看哪些路还走得通',
  career_change: '要判断转向时哪些证据还在、哪些要重来',
  career_choice: '要确认一个可以先验证的方向',
  exploration: '还没有收成一个可以验证的决定',
}

function heading(clock, index) {
  const [start, end, name] = clock[index]
  return `【${start}—${end} 分钟｜${name}】`
}

function leaders(scores, order) {
  const max = Math.max(...order.map(key => scores[key]))
  const tied = order.filter(key => scores[key] === max)
  return { keys: tied.slice(0, 2), hidden: Math.max(0, tied.length - 2), score: max }
}

function named(keys, labels, extra = {}) {
  return keys.map(key => extra[key] ? `${labels[key]}（${extra[key]}）` : labels[key]).join('、')
}

function actionFor(gap, recordId) {
  if (!gap) return '近期：把已检索记录里的一条任务和学生经历逐句对照，标出对得上和还不知道的部分。'
  if (gap.includes('城市')) return '近期：先确认城市是已知还是未知；再把已写下的经历拆成动作、结果和能给人看的材料。'
  if (gap.includes('经历')) return `近期：把已经写下的经历拆成动作、结果和能给人看的材料${recordId ? `，并对照记录 ${recordId}` : ''}。`
  if (gap.includes('招聘') || gap.includes('资格')) return '近期：把资格、开放状态和时间分别标成已知或还不知道，不把未知写成已经核实的条件。'
  return `近期：针对「${gap}」补一条可以核对的材料。`
}

function logOf(probe, name) {
  return probe.logs.find(item => item.name === name)
}

function statusSentence(log, empty) {
  if (!log || log.status === 'skipped') return `${log?.name || '该'}探头未运行。不补造记录。`
  if (log.status === 'error') return `${log.name}探头失败。失败保持为失败，不补造记录。`
  if (log.status === 'not_found') return `${log.name}探头状态：未检索到。${empty}`
  return ''
}

export function buildCareerScript(form, probe) {
  const profile = profileFromForm(form)
  const clock = CLOCKS[profile.duration] || CLOCKS[30]
  const scores = profile.scores?.RIASEC && profile.scores?.BIG5 && profile.scores?.VALUES ? profile.scores : null
  const said = profile.question || profile.concern || ''
  const core = said
    ? `学生原文是「${said.slice(0, 80)}」。这次要处理的是：${DECISION_ZH[probe.decision] || DECISION_ZH.exploration}。`
    : '学生还没有说出要解决的决定。核心问题保持未知，不替学生指定职业。'
  const durationNote = profile.durationRequested && profile.durationRequested !== '25' && profile.durationRequested !== '30'
    ? '本次填写的时长不是已确认的 25 或 30，这里按 30 分钟九环节，不另造时间表。'
    : ''
  const majorLog = logOf(probe, '专业')
  const occupationLog = logOf(probe, '职业')
  const taskLog = logOf(probe, '任务')
  const skillLog = logOf(probe, '技能')
  const pathLog = logOf(probe, '路径')
  const gapLog = logOf(probe, '信息缺口')
  const occupationRecords = occupationLog?.status === 'found' ? occupationLog.records : []
  const citedRecords = [
    ...occupationRecords,
    ...(taskLog?.status === 'found' ? taskLog.records : []),
    ...(skillLog?.status === 'found' ? skillLog.records : []),
  ]
  const citedIds = [...new Set(citedRecords.map(record => record.id))]
  const interest = scores ? leaders(scores.RIASEC, ORDER.RIASEC) : null
  const personality = scores ? leaders(scores.BIG5, ORDER.BIG5) : null
  const values = scores ? leaders(scores.VALUES, ORDER.VALUES) : null

  const opening = [
    heading(clock, 0),
    durationNote,
    `处境：${profile.school || '学校未填写'}，专业${profile.major || '未填写'}，年级${profile.grade || '未填写'}。城市${profile.city ? `是学生填写的「${profile.city}」，尚未核验` : '未知'}。经历采用学生原文「${profile.experience || '未填写'}」，还没有另作核验。`,
    `核心问题：${core}`,
    '先把处境和核心问题说完，再看测评结论。',
  ].filter(Boolean).join('\n')

  const holland = scores
    ? `测评线索：霍兰德只说明工作内容偏好。作答里更突出的是${named(interest.keys, RIASEC, ACTIVITY)}，自陈分数 ${interest.score}。${interest.hidden ? '还有同分项，这里不逐维展开，也不按顺序宣布第一名。' : ''}这不是能力证明，也不是录用结论。这一段不点职业名称。`
    : '测评线索：这次没有传入霍兰德六维分数。结论保持未知，不能把未作答说成工作内容偏好。'
  const big5 = scores
    ? `测评线索：大五只说明行为风格和工作环境。作答里更突出的是${named(personality.keys, BIG5, BIG5_NOTE)}，自陈分数 ${personality.score}。${personality.hidden ? '还有同分项，这里不逐维展开。' : ''}这一段不点职业名称。`
    : '测评线索：这次没有传入大五五维分数。行为风格保持未知。'
  const anchors = scores
    ? `测评线索：八个价值只说明想要的工作条件。作答里更突出的是${named(values.keys, VALUES)}，自陈分数 ${values.score}。${values.hidden ? '还有同分项，这里不逐维展开，也不按顺序宣布第一名。' : ''}价值与兴趣如果不一致，两边都保留，不互相抵消。这一段不点职业名称。`
    : '测评线索：这次没有传入八个价值分数。工作条件偏好保持未知。'
  const cross = '测评线索：三量表交叉只把上面三条结论并列。兴趣看活动，人格看风格和环境，价值看条件。专业、技能、经历和现实条件另外核对，不合成总分，也不做加权。'

  const knowledge = ['职业知识：']
  knowledge.push(statusSentence(majorLog, '不把未查到的名称写成专业身份。') || `专业记录 ${majorLog.records[0].id}（${majorLog.records[0].source}）对应「${majorLog.records[0].title}」。这只确认专业身份，不是岗位分配。`)
  if (!occupationRecords.length) {
    knowledge.push(citedIds.length
      ? '职业探头未单独运行。下面的任务或技能摘录来自已经检索到的记录，不另补职业名称。'
      : statusSentence(occupationLog, '不补造职业名称，也不把学生说出的方向写成已经查到的职业。'))
  } else {
    for (const record of occupationRecords) {
      knowledge.push(`记录 ${record.id}（${record.source}）标题是 ${record.title}。摘录按 O*NET-SOC 编码顺序排列，这个顺序不是适合程度。`)
    }
  }
  if (taskLog && taskLog.status !== 'skipped') {
    knowledge.push(taskLog.status === 'found'
      ? `任务摘录来自记录 ${taskLog.records[0].id}：${taskLog.records[0].title}`
      : statusSentence(taskLog, '不编造日常任务。'))
  }
  if (skillLog && skillLog.status !== 'skipped') {
    knowledge.push(skillLog.status === 'found'
      ? `技能摘录来自记录 ${skillLog.records[0].id}，名称包括 ${[...new Set(skillLog.records.map(item => item.title))].slice(0, 4).join('、')}。这是美国职业资料里的技能词，不是这个学生的能力。`
      : statusSentence(skillLog, '不编造技能清单。'))
  }
  const cases = probe.logs.map(log => log.case_lookup).find(Boolean)
  if (cases?.status === 'found') {
    for (const record of cases.records) {
      knowledge.push(`咨询案例 ${record.id}（${record.source}，原记录 ${record.source_record_id}，${record.license}）。${record.summary}`)
    }
  } else if (cases?.status === 'error') {
    knowledge.push('咨询案例读取失败。失败保持为失败，不补造案例。')
  } else if (cases?.status === 'not_found') {
    knowledge.push('没有对上的咨询案例。不把别的决策类型拿来充数。')
  }
  if (citedIds.length >= 2) knowledge.push('这几条记录要放在一起做取舍，不把编码靠前当成更好。')
  else if (citedIds.length === 1) knowledge.push('只有一条检索记录，这还不是多条职业之间的比较。')
  else knowledge.push('没有检索到职业，不做职业比较。')
  knowledge.push('差异并列：兴趣里的活动、人格里的风格、价值里的条件、专业身份、已写经历和未知的现实条件，是分开的几件事。对不上的时候并列保留，不互相抵消，也不用来淘汰职业。')
  const judgment = citedIds[0]
    ? `判断：判断 J1 依据记录 ${citedIds[0]} 和${said ? `学生原文「${said.slice(0, 40)}」` : '学生已经写下的专业或经历'}。可以先讨论这条记录里的任务和标题是否接近学生想做的活动。检索命中不能解释成录用。`
    : `判断：判断 J1 依据${said ? `学生原文「${said.slice(0, 40)}」` : '目前缺少的学生原文'}。职业记录没有命中，所以判断停在信息不足。`
  knowledge.push(judgment)

  const path = ['路径：']
  if (pathLog?.status === 'found') {
    const sample = pathLog.records.slice(0, 3)
    path.push(`相关标题只来自已检索记录：${sample.map(item => `${item.title}（${item.id}，经由 ${item.via}）`).join('、')}。`)
    path.push('准备水平分组是美国资料里的 Job Zone，不是中国学历门槛，也不是晋升通道。')
  } else {
    path.push(statusSentence(pathLog, '不把专业名称改写成国内晋升路线。'))
  }
  const gaps = gapLog?.gaps || []
  path.push(gaps.length ? `路径要补的是信息缺口：${gaps.join('、')}。` : '这次没有列出新的信息缺口。')
  path.push('下一步只对应这些缺口，不指向本公司的供给。')

  const action = [
    heading(clock, 7),
    '分阶段行动对着信息缺口来。',
    actionFor(gaps[0], citedIds[0]),
    '中期：城市、时间和资格里还不知道的部分保持未知，不补成已经核实的条件。',
    '复盘时兴趣和价值继续并列，不合成总分。',
  ].join('\n')

  const closing = [
    heading(clock, 8),
    `咨询总结：今天的核心问题是${said ? `「${said.slice(0, 40)}」` : '未知'}。职业知识只引用了探头返回的记录。还不知道的保持未知。`,
    '请您用自己的话复述第一步，并记下还不知道的部分。',
  ].join('\n')

  return [
    opening,
    [heading(clock, 1), holland].join('\n'),
    [heading(clock, 2), big5].join('\n'),
    [heading(clock, 3), anchors].join('\n'),
    [heading(clock, 4), cross].join('\n'),
    [heading(clock, 5), ...knowledge].join('\n'),
    [heading(clock, 6), ...path].join('\n'),
    action,
    closing,
  ].join('\n\n')
}
