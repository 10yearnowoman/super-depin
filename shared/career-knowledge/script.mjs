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
  N: '压力下的自我感受更明显，可以留意压力出现的场景',
  O: '更习惯需要尝试新做法的环境',
}
const VALUES = { TF: '技术职能', GM: '综合管理', AU: '自主独立', SE: '安全稳定', EC: '创业创造', SV: '服务奉献', CH: '纯粹挑战', LS: '生活方式' }
const ORDER = {
  RIASEC: ['R', 'I', 'A', 'S', 'E', 'C'],
  BIG5: ['E', 'A', 'C', 'N', 'O'],
  VALUES: ['TF', 'GM', 'AU', 'SE', 'EC', 'SV', 'CH', 'LS'],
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

export function scriptHeadings(duration) {
  const clock = CLOCKS[duration] || CLOCKS[30]
  return clock.map((_, index) => heading(clock, index))
}

function tryOut(label, task) {
  if (/软件|开发|编程/.test(label)) return '选一个校园里的小麻烦，做出能解决它的最小功能，找同学试用后修正一个问题'
  if (/媒体|新闻|传播|编辑/.test(label)) return '围绕同一个校园问题采访两个人，写一篇短稿，根据读者反馈改一次标题和开头'
  if (/机械/.test(label)) return '选一件常用物品，画出一个部件的结构草图，说明尺寸和材料会如何影响使用'
  if (/设计|视觉/.test(label)) return '为一次校园活动做两版提案，记录使用者的选择和修改意见'
  return task ? `以“${task}”为题，做一页工作样例，找一位了解这类工作的老师点评` : '先找到一位参与过的人，记录他上周做了什么，交付了什么'
}

// Short Chinese renderings of the first task in the cited O*NET 31.0 records.
const taskLabels = {
  '15-1252.00': '分析需求，规划新系统的部署或已有系统的修改',
  '17-2141.00': '读懂工程图、示意图或计算机生成的技术报告',
  '27-3023.00': '用电脑撰写评论、专栏或脚本',
  '27-3041.00': '修改稿件，改善可读性',
  '27-4032.00': '调整不同机位的切换点，让镜头衔接流畅',
}
export function comparisonText(options) {
  return options.map(({ label, code, title, task }) => {
    const evidence = code && task ? `美国 O*NET 的一个任务示例是${taskLabels[code] || task}（${title}，${code}）。` : '目前未检索到明确的任务记录，先确认您指的是哪类日常工作。'
    return `谈到「${label}」，${evidence} 可以试试这个练习：${tryOut(label, task)}。`
  }).join('\n')
}

export function buildCareerScript(form, probe) {
  const profile = profileFromForm(form)
  const scores = profile.scores
  const context = [profile.school, profile.major, profile.grade].filter(Boolean).join(' · ')
  const question = profile.question || profile.direction
  const activity = scores ? leaders(scores.RIASEC, ORDER.RIASEC) : null
  const style = scores ? leaders(scores.BIG5, ORDER.BIG5) : null
  const values = scores ? leaders(scores.VALUES, ORDER.VALUES) : null
  const task = probe.logs.find(log => log.name === '任务')?.records[0]
  const occupation = probe.logs.find(log => log.name === '职业')?.records[0]
  const source = task || occupation
  const options = probe.comparison || []
  const comparing = probe.decision === 'compare'
  const evidence = source
    ? `从 O*NET 的美国职业资料看，有个例子值得核对（${source.id}）：${source.title}。您对其中哪部分有兴趣？`
    : '目前未检索到具体的职业记录。您能举一个想尝试的工作场景吗？'
  const comparison = options.length === 2
    ? comparisonText(options) + '\n如果两边都只有半天，您更愿意反复打磨哪一份成果？哪种困难会让您想继续学，哪种会让您想换方向？'
    : comparing ? '目前缺少可以逐一比较的两个具体方向。您能分别举一个想做的任务吗？' : evidence
  const failures = probe.logs.filter(log => log.status === 'error' || log.case_lookup?.status === 'error')
  const unknown = failures.length ? '其中部分资料查询失败，我们先把这点留待核实。' : ''
  const bodies = [
    `${context ? '您目前的情况是' + context + '。' : ''}${profile.experience ? '您提到过「' + profile.experience + '」。' : ''}${question ? '今天我们先聊「' + question + '」。' : '今天最希望解决的一个问题是什么？'}如果谈完能帮您做一个决定，您希望它是什么？`,
    activity ? `从工作内容偏好看，${named(activity.keys, RIASEC, ACTIVITY)}的分数为 ${activity.score}。${activity.hidden ? '还有其他同分项，先从经历里找线索。' : ''}兴趣和能力需要分开看。您最近一次主动花时间做类似事情是在什么时候？` : '您会主动花时间做哪些事？能说说最近一次的经历吗？',
    style ? `在行为风格上，${named(style.keys, BIG5, BIG5_NOTE)}为 ${style.score}。回想最近一次团队合作，什么样的工作环境让您更顺手？` : '您更容易在什么样的团队和节奏下进入状态？',
    values ? `谈到工作条件，您在${named(values.keys, VALUES)}上的分数为 ${values.score}。如果为了它需要放弃一个感兴趣的任务，您会怎么选？` : '选择工作时，哪些条件是您很难让步的？',
    `我们把喜欢的活动、习惯的节奏和在意的条件放在一起。${activity && values ? '一边是' + named(activity.keys, RIASEC) + '相关的活动，另一边是' + named(values.keys, VALUES) + '。' : ''}如果两边有冲突，您愿意先试哪一种安排？`,
    comparison + unknown,
    `${profile.experience ? '先从您已有的经历里选一段，写下您独立完成的部分，以及能展示的结果。' : '我们先用一份小作品来了解您做具体任务的感受。'}${profile.city ? '再结合您提到的' + profile.city + '，核实能投入的时间和地点。' : '您可以接受的地点和时间范围还需要确认。'}试过之后，如果过程喜欢、成果也有反馈，我们再加大投入。如果只喜欢最后的结果，就换一个环节再试。`,
    `这周，${options.length === 2 ? '给两个练习分配同样长的时间，各留下一份作品和一次反馈' : tryOut(profile.direction || profile.major, task?.title)}。下周我们一起复盘，看看哪一步让您主动想再做一次，哪些技能还需要练习。`,
    `围绕${question ? '「' + question.slice(0, 80) + '」' : '今天的选择'}，请您说说准备先做什么，什么时候能完成？下次我们带着样例和反馈再决定。`,
  ]
  return scriptHeadings(profile.duration).map((title, i) => title + '\n' + bodies[i]).join('\n\n')
}

export function refineScript(text, action) {
  if (action === 'shorter') return text.split('\n').map(line => {
    if (line.startsWith('【') || /\d{2}-\d{4}\.\d{2}|未检索到|失败/.test(line)) return line
    return line.replace(/^(我们|请您|谈到工作条件，|如果谈完能帮您做一个决定，)/, '').replace(/。您最近一次.*$/, '。')
  }).join('\n')
  const opening = action === 'warmer' ? '别着急，我们慢慢聊。' : '我们先明确本次咨询的重点。'
  return text.replace(/^(【[^】]+】\s*)(?:别着急，我们慢慢聊。|我们先明确本次咨询的重点。)*/, '$1' + opening)
}
