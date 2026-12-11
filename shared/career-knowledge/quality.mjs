import { scriptHeadings } from './script.mjs'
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

function gate(name, passed, evidence) {
  return { name, result: passed ? '通过' : '未通过', evidence }
}

function item(name, result, evidence) {
  return { name, result, evidence }
}

export function evaluateDelivery(script, probe, profile = {}) {
  const text = String(script || '')
  const titles = text.match(/【[^】]*分钟[^】]*】/g) || []
  const sections = text.split(/【[^】]*分钟[^】]*】/g).slice(1).map(s => s.trim())
  const expected = scriptHeadings(profile.duration || (titles.at(-1)?.includes('—25 ') ? '25' : '30'))
  const timeOk = titles.length === 9 && expected.every((title, i) => title === titles[i] && sections[i])
  const [opening = '', interest, personality, values, cross, choice = '', path = '', action = '', closing] = sections
  const logs = probe.logs || []
  const selected = new Set(probe.selected)
  const probeOk = logs.length === 6 && new Set(logs.map(log => log.name)).size === 6 && logs.every(log =>
    ['found','skipped','not_found','error'].includes(log.status) && Number.isFinite(log.duration_ms) &&
    Array.isArray(log.records) && log.records.every(r => r.id && r.source) &&
    (selected.has(log.name) ? log.status !== 'skipped' && log.request : log.status === 'skipped') &&
    (!log.case_lookup || log.case_lookup.status !== 'error'))
  const records = logs.flatMap(log => log.records || [])
  const ids = new Set(records.map(r => r.id))
  const cited = text.match(/\b\d{2}-\d{4}\.\d{2}\b/g) || []
  const invalid = cited.find(code => !ids.has(code))
  const missing = logs.some(log => log.status === 'error' || log.case_lookup?.status === 'error')
  const unsupported = /保证录用|保证入职|保送|职业适配率|适合度\s*\d|综合得分|匹配度\s*\d|一定适合|证明您具备/.test(text)
  const sales = /报价|促签|购买|推荐.{0,8}(陪跑|公司产品|付费)|\d[\d,.]*\s*元/.test(text)
  const blocked = /24365|职业分类大典|年薪|美元|小柚|我曾在|我从业/.test(text)
  const comparison = probe.comparison || []
  const compares = comparison.length === 2 && comparison.every(({label,code,task}) =>
    choice.includes(label) && (code && task ? choice.includes(code) : /未检索到|待核实/.test(choice))) &&
    /试|比较|区别|不同|相比|更愿意/.test(choice)
  const compareOk = probe.decision === 'compare'
    ? comparison.length === 2 ? compares : /缺少|待核实/.test(choice) && /两个|分别/.test(choice) && /[？?]/.test(choice)
    : !!choice
  const context = !profile.major || text.includes(profile.major)
  const checks = [
    [!!opening && !/分数/.test(opening), '开场先讨论学生处境'],
    [/问题|决定|目标|聊|希望|选择|困惑/.test(opening), '开场需要明确本次问题'],
    [!unsupported, '检查能力、录用与匹配率断言'],
    [!invalid && (!missing || /失败|待核实/.test(text)), invalid ? '记录外编码 ' + invalid : '核对引用和失败提示'],
    [!!cross && !unsupported, '保留三量表交叉分析'],
    [compareOk && (cited.length > 0 || /未检索到|待核实|缺少/.test(choice)), '比较时逐项指出方向、任务依据与取舍'],
    [!!path && !sales, '保留独立发展路径'],
    [!!interest && !!personality && !!values && !!closing, '核对咨询环节内容'],
    [timeOk, '按所选时长保留九个完整环节和原时间标题'],
    [!sales, '核对价格与购买引导'],
    [!blocked, '核对履历、薪资和资料来源'],
    [!missing || /失败|待核实/.test(text), '检索失败需标注'],
  ]
  const gates = checks.map(([ok, evidence], i) => gate(GATE_NAMES[i], ok, evidence))
  const criteria = [
    [!invalid && !unsupported, '核对引用和绝对化断言'],
    [!!interest && !!personality && !!values && !unsupported, '检查三量表解释和能力边界'],
    [!invalid && !!choice, '核对职业引用编号'],
    [checks[1][0], '开场问题'],
    [context, '专业与当前档案一致'],
    [checks[5][0], '核对判断的引用'],
    [compareOk, '逐项核对待比较方向'],
    [!!path, '存在发展路径'],
    [/周|天|近期|月/.test(action) && /作品|反馈|任务|样例|草图|确认|试用|采访|记录/.test(action), '检查时限和动作'],
    [null, '请顾问复核措辞及判断'],
    [timeOk, '逐段检查时间'],
    [probeOk, '核对六个探头状态和来源'],
  ]
  return { checker: 'shared/career-knowledge/quality.mjs', generator_self_score: null, gates,
    quality_items: criteria.map(([ok, evidence], i) => item(ITEM_NAMES[i], ok === null ? '需人工复核' : ok ? '通过' : '未通过', evidence)) }
}
