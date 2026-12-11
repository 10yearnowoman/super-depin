import { conversation, interestLine } from './script.mjs'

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
const VALUES = { TF: '专业技术', GM: '综合管理', AU: '自主独立', SE: '安全稳定', EC: '创业创造', SV: '社会服务', CH: '追求挑战', LS: '生活平衡' }

function highest(scores, order) {
  const max = Math.max(...order.map(key => scores[key]))
  return order.filter(key => scores[key] === max)
}

function listScores(scores, order, labels) {
  return order.map(key => `${labels[key]} ${scores[key]}`).join('、')
}

export function buildCareerReport({ profile, result }) {
  const scores = result.scores
  const interests = highest(scores.RIASEC, RIASEC_ORDER)
  const values = highest(scores.VALUES, VALUE_ORDER)
  const c = conversation(profile)
  const background = [
    [profile.name, profile.school, profile.major, profile.grade, profile.city].filter(Boolean).join(' · '),
    profile.question && '想解决的问题　' + profile.question,
    profile.direction && '正在考虑　' + profile.direction,
    profile.experience && '做过的事　' + profile.experience,
  ].filter(Boolean).join('\n')
  const holland = interests.length > 1 ? '有几类活动你都愿意尝试。想想上一次赶进度的时候，你最舍不得交给别人的是哪一步？'
    : `你对${RIASEC_ACTIVITY[interests[0]]}这类事情比较感兴趣。最近一次主动花时间做这件事是什么时候？`
  const priorities = values.length === 1 ? `你比较看重“${VALUES[values[0]]}”。上次选实习或课程时，它影响了你最后的决定吗？`
    : '如果一份工作能让你自己安排时间，另一份能让你跟着有经验的人学，眼下你会先选哪份？'
  const sections = [
    { id:'background', title:'你这次想解决的问题', body:background },
    { id:'holland', title:'你喜欢做什么', body:listScores(scores.RIASEC,RIASEC_ORDER,RIASEC)+'\n'+holland },
    { id:'big5', title:'你习惯怎么做事', body:listScores(scores.BIG5,BIG5_ORDER,BIG5)+'\n想想上一次赶进度。你喜欢先自己做出一版，还是和同伴边聊边改？找实习时，可以问问团队一般怎么分工。' },
    { id:'values', title:'选工作时你看重什么', body:listScores(scores.VALUES,VALUE_ORDER,VALUES)+'\n'+priorities },
    { id:'reality', title:'从经历里找线索', body:c.past+'\n'+c.constraint },
    { id:'directions', title:'几份工作的日常', body:c.options.join('\n') || c.opening },
    { id:'path', title:'第一份工作与三五年后的可能', body:c.path },
    { id:'actions', title:'毕业前的选择', body:c.routes.join('\n') },
  ]
  const slides = [
    {title:'今天想聊什么',body:profile.question || c.opening},
    {title:'从一次亲身经历说起',body:c.past},
    {title:'这点像你吗？',body:interestLine(scores)},
    ...c.roles.map(r=>({title:r.title,body:r.incident+'\n'+r.work+'\n'+r.cost})),
    {title:'哪种日常更吸引你？',body:'你喜欢的是哪个环节？\n哪一部分让你犹豫？'},
    {title:'哪些条件不能让步？',body:c.constraint},
    {title:'三五年后可能负责什么？',body:c.roles.map(r=>r.growth).join('\n') || c.past},
    {title:'第一份工作',body:c.roles.map(r=>r.title+' · '+(r.entry || r.work.split('，')[0])).join('\n') || c.opening},
    {title:'毕业时怎么选？',body:c.routes.join('\n')},
    {title:'聊完以后',body:'现在更倾向哪条路？\n什么情况会让你改变主意？'},
  ]
  return { version:'depin-career-report-v2', source:'', sections, slides }
}

// The score rows come from the questionnaire. The rest is written for the reader.
export function composeMaterials(report, materials, edits) {
  const sections = report.sections.map(section => {
    if (Object.hasOwn(edits, section.id)) return { ...section, body: edits[section.id] }
    const text = materials?.report?.[section.id]
    if (section.id === 'background' || typeof text !== 'string' || !text.trim()) return section
    const row = ['holland','big5','values'].includes(section.id) ? section.body.split('\n')[0]+'\n' : ''
    return { ...section, body:row + text.trim() }
  })
  const slides = Array.isArray(materials?.slides) ? materials.slides.flatMap(page =>
    typeof page?.title === 'string' && typeof page.body === 'string' ? [{title:page.title,body:page.body}] : []) : []
  return { sections, slides: slides.length ? slides : report.slides }
}
