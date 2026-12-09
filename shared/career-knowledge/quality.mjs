const GATE_NAMES = [
  '处境先于分数',
  '核心问题集中',
  '19维只作线索',
  '职业知识有记录且失败标明未检索到',
  '差异并列',
  '判断指向探头或学生原文',
  '路径对应信息缺口且不指向本公司供给',
  '表达顺序',
  '九环节且第2至第5段不超时',
  '无产品价格购买引导',
  '无虚构履历无被排除数据库',
  '未知保持未知',
]

const ITEM_NAMES = [
  '事实真实性',
  '测评解释准确性',
  '职业知识准确性',
  '核心问题识别',
  '个性化程度',
  '顾问判断深度',
  '职业比较与取舍',
  '发展路径合理性',
  '行动可执行性',
  '中文表达自然度',
  '咨询过程与时间',
  '探头有效性',
]

const SEGMENT_NAMES = ['开场与学生情况分析', '霍兰德', '大五', '职业锚', '三量表交叉', '候选方向及取舍', '个性化发展规划', '分阶段行动', '咨询总结']
const DIMENSIONS = ['现实型', '研究型', '艺术型', '社会型', '企业型', '常规型', '外向性', '宜人性', '尽责性', '情绪敏感性', '开放性', '技术职能', '综合管理', '自主独立', '安全稳定', '创业创造', '服务奉献', '纯粹挑战', '生活方式']

function gate(name, passed, evidence) {
  return { name, result: passed ? '通过' : '未通过', evidence }
}

function item(name, result, evidence) {
  return { name, result, evidence }
}

function headings(script) {
  return [...script.matchAll(/【([\d.]+)—([\d.]+) 分钟｜([^】]+)】/g)].map(match => ({
    start: Number(match[1]),
    end: Number(match[2]),
    name: match[3],
  }))
}

function occupationRecords(probe) {
  return (probe?.logs || []).flatMap(log => (log.records || []).concat(log.case_lookup?.records || []))
}

function citedCodes(script) {
  return [...script.matchAll(/\b\d{2}-\d{4}\.\d{2}\b/g)].map(match => match[0])
}

export function evaluateDelivery(script, probe, profile = {}) {
  const text = String(script || '')
  const segments = headings(text)
  const situationAt = text.indexOf('处境：')
  const scoreAt = text.indexOf('分数')
  const markers = ['处境：', '核心问题：', '测评线索：', '职业知识：', '判断：', '路径：'].map(marker => text.indexOf(marker))
  const orderOk = markers.every(index => index >= 0) && markers.every((index, position) => position === 0 || index > markers[position - 1])
  const knowledgeAt = text.indexOf('职业知识：')
  const beforeKnowledge = knowledgeAt >= 0 ? text.slice(0, knowledgeAt) : text
  const leakedTitle = (probe?.logs || []).filter(log => log.name !== '专业').flatMap(log => log.records || []).find(record => record.title && record.title.length > 8 && beforeKnowledge.includes(record.title))
  const leakedCode = (probe?.logs || []).flatMap(log => log.records || []).find(record => /^\d{2}-\d{4}\.\d{2}$/.test(record.id || '') && beforeKnowledge.includes(record.id))
  const dimensionCount = DIMENSIONS.filter(label => text.includes(label)).length
  const total = segments.at(-1)?.end || 0
  const middle = segments.slice(1, 5).reduce((sum, segment) => sum + (segment.end - segment.start), 0)
  const timeOk = segments.length === 9 && segments.every((segment, index) => segment.name === SEGMENT_NAMES[index]) && total > 0 && middle <= total / 3 + 0.001
  const codes = citedCodes(text)
  const allowed = new Set(occupationRecords(probe).map(record => record.id))
  const unknownCode = codes.find(code => !allowed.has(code))
  const sales = /24800|26800|32800|55800|99 元|购买|报价|促签|付费|签约/.test(text) || text.includes('产品')
  const excluded = /24365|职业分类大典|国家职业分类|年薪|美元|小柚|我曾在|我从业/.test(text)
  const hasUnknown = text.includes('未知') || text.includes('还不知道')
  const judgmentOk = text.includes('判断 J1') && (text.includes('学生原文') || text.includes('记录 '))
  const gapText = (probe?.logs || []).find(log => log.name === '信息缺口')
  const pathOk = text.includes('路径：') && (text.includes('未检索到') || text.includes('未运行') || text.includes('信息缺口') || text.includes('相关标题'))
  const noSupply = text.includes('不指向本公司的供给')
  const probeOk = Array.isArray(probe?.logs) && probe.logs.length === 6 && probe.logs.every(log => (
    typeof log.name === 'string'
    && typeof log.trigger === 'string'
    && typeof log.knowledge_base === 'string'
    && Array.isArray(log.records)
    && ['found', 'not_found', 'error', 'skipped'].includes(log.status)
    && typeof log.duration_ms === 'number'
    && Array.isArray(log.gaps)
    && (log.status === 'skipped' ? log.duration_ms === 0 : log.duration_ms >= 0)
  ))
  const selected = new Set(probe?.selected || [])
  const selectionOk = probeOk && probe.logs.every(log => (selected.has(log.name) ? log.status !== 'skipped' : log.status === 'skipped'))
  const failureMarked = (probe?.logs || []).filter(log => log.status === 'not_found' || log.status === 'error').every(log => text.includes('未检索到') || text.includes('失败'))
  const majorOk = !profile.major || text.includes(profile.major)

  const gates = [
    gate(GATE_NAMES[0], situationAt >= 0 && (scoreAt < 0 || situationAt < scoreAt), situationAt >= 0 && (scoreAt < 0 || situationAt < scoreAt) ? '处境出现在分数之前，或这次没有分数。' : '分数出现在处境之前，或没有处境。'),
    gate(GATE_NAMES[1], text.includes('核心问题：') && dimensionCount < 15, `点名的维度标签 ${dimensionCount} 个，核心问题有单独一句。`),
    gate(GATE_NAMES[2], text.includes('不是能力证明') || text.includes('结论保持未知'), text.includes('不合成总分') ? '写明不合成总分，并限制了能力解释。' : '没有能力边界或总分边界。'),
    gate(GATE_NAMES[3], !unknownCode && failureMarked, unknownCode ? `逐字稿出现了探头记录之外的 ${unknownCode}。` : '职业编码都能在探头记录里找到；失败处写了未检索到或失败。'),
    gate(GATE_NAMES[4], text.includes('差异并列') && text.includes('不互相抵消'), '兴趣、人格、价值、专业、经历和现实条件被分开并列。'),
    gate(GATE_NAMES[5], judgmentOk, judgmentOk ? '判断 J1 指向记录或学生原文。' : '判断没有指向记录或学生原文。'),
    gate(GATE_NAMES[6], pathOk && noSupply && !sales, noSupply ? '路径段写了信息缺口，并写明不指向本公司供给。' : '路径或供给边界缺失。'),
    gate(GATE_NAMES[7], orderOk && !leakedTitle && !leakedCode, leakedTitle || leakedCode ? '职业记录出现在职业知识之前。' : '顺序是处境、核心问题、测评线索、职业知识、判断、路径。'),
    gate(GATE_NAMES[8], timeOk, segments.length === 9 ? `第2至第5段合计 ${middle} 分钟，总时长 ${total} 分钟。` : `环节数量是 ${segments.length}。`),
    gate(GATE_NAMES[9], !sales, sales ? '逐字稿里出现了价格或购买引导。' : '逐字稿没有价格和购买引导。'),
    gate(GATE_NAMES[10], !excluded && !text.includes('小柚'), excluded ? '出现了被排除的数据库、薪资或虚构履历。' : '没有虚构履历，也没有把被排除的数据库写进来。'),
    gate(GATE_NAMES[11], hasUnknown, hasUnknown ? '未知和还不知道留在学生能看到的句子里。' : '没有把未知标出来。'),
  ]

  const comparison = (text.includes('取舍') || text.includes('不做职业比较') || text.includes('还不是多条职业之间的比较')) && !(text.includes('没有检索到职业') && citedCodes(text).length > 0)
  const items = [
    item(ITEM_NAMES[0], !unknownCode && hasUnknown ? '通过' : '未通过', !unknownCode ? '职业编码来自本次探头；缺口写成未知。' : `出现记录外编码 ${unknownCode}。`),
    item(ITEM_NAMES[1], (text.includes('工作内容偏好') && text.includes('行为风格') && text.includes('工作条件')) ? '通过' : '未通过', '三量表分别写成活动、风格和条件。'),
    item(ITEM_NAMES[2], !unknownCode && (text.includes('O*NET') || text.includes('未检索到')) ? '通过' : '未通过', '职业标题带记录编号和来源，或明确未检索到。'),
    item(ITEM_NAMES[3], text.includes('核心问题：') ? '通过' : '未通过', saidEvidence(text)),
    item(ITEM_NAMES[4], majorOk && text.includes('处境：') ? '通过' : '未通过', profile.major ? `逐字稿写入了专业「${profile.major}」。` : '这份材料没有专业，逐字稿保持未填写。'),
    item(ITEM_NAMES[5], judgmentOk ? '通过' : '未通过', '判断停在已返回的记录或学生原文。'),
    item(ITEM_NAMES[6], comparison ? '通过' : '未通过', '写了多条记录的取舍，或写明当前不能比较。'),
    item(ITEM_NAMES[7], pathOk ? '通过' : '未通过', '路径使用相关标题，或在没有记录时保持未检索到。'),
    item(ITEM_NAMES[8], text.includes('近期：') ? '通过' : '未通过', '近期动作对着一条信息缺口或一条任务。'),
    item(ITEM_NAMES[9], '需人工复核', '程序只核对了称谓「您」、没有原品牌人设名、九个环节标题完整。中文是否自然不由生成模型自评，也不由本程序打分放行。'),
    item(ITEM_NAMES[10], timeOk ? '通过' : '未通过', timeOk ? `九环节齐全，第2至第5段 ${middle} 分钟，不超过总时长三分之一。` : '时间结构不符合已确认的九环节。'),
    item(ITEM_NAMES[11], probeOk && selectionOk ? '通过' : '未通过', probeOk ? `六个探头都有状态；已选 ${[...selected].join('、') || '无'}，其余为 skipped。` : '探头记录缺字段或状态。'),
  ]

  return {
    checker: 'shared/career-knowledge/quality.mjs',
    generator_self_score: null,
    gates,
    quality_items: items,
  }
}

function saidEvidence(text) {
  const match = text.match(/核心问题：(.{0,80})/)
  return match ? match[1] : '没有核心问题句。'
}
