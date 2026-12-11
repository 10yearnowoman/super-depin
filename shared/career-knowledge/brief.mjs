import { artsPreparation } from '../../knowledge-base/career/03-roles/arts.mjs'
import { professionalContext } from '../../knowledge-base/career/03-roles/match.mjs'

const references = [
  [/.*/, '国家大学生就业服务平台 · 岗位与地区', 'https://www.ncss.cn/'],
  [/.*/, '研招网 · 招生目录', 'https://yz.chsi.com.cn/'],
  [/公考|考公|公务员/, '国家公务员局 · 招录', 'https://www.scs.gov.cn/'],
  [/教师|教编|师范/, '教育考试院 · 教师资格考试', 'https://ntce.neea.edu.cn/'],
  [/法学|法考|律师/, '司法部 · 法律职业资格考试公告', 'https://www.moj.gov.cn/'],
  [/质量工程师|机械|工艺/, 'B站 · 工厂质量工程师的一天（个人视角）','https://www.bilibili.com/video/BV1T3PLexEgg/'],
  [/审计|会计|财务/, 'B站 · 固定资产审计案例（个人讲解）','https://www.bilibili.com/video/BV1fm42157AX/'],
  [/计算机|软件测试|测试开发/, '哔哩哔哩校招 · 测试开发岗位示例','https://jobs.bilibili.com/campus/positions/29722'],
  [/内容运营|新闻|社群|公众号/, '小红书实习 · 官号内容与社群反馈','https://job.xiaohongshu.com/campus/intern/position/22810'],
  [/招聘运营|人力资源|传播/, '小红书实习 · 员工故事与社交媒体','https://job.xiaohongshu.com/campus/intern/position/23186'],
  [/大四|毕业|补录/, '知乎 · 春招补录讨论（个人观点）','https://www.zhihu.com/question/13658223162/answer/2038932291037159936'],
  [/信息安全|网络安全/, '小红书校招 · 安全岗位示例','https://job.xiaohongshu.com/campus/position/23176'],
]

export function brief(profile) {
  const {grade='',city='',direction='',experience='',question=''} = profile
  const replies = Array.isArray(profile.replies) ? profile.replies : []
  const base = professionalContext({...profile, answer:profile.answer || replies.at(-1)})
  const arts = artsPreparation(profile,base)
  const {subject,code,industry} = base
  const {field,roles} = arts || base
  const text = [subject,direction,experience,question,...replies,profile.answer,city].join(' ')
  const examples = arts ? [...arts.examples] : industry ? [industry] : []
  if (roles.some(r=>r.title==='内容运营')) examples.push('小红书运营实习示例：既写官号，也从用户群整理反馈。可以比较学生喜欢创作还是持续回应用户。')
  if (roles.some(r=>r.title==='软件测试')) examples.push('哔哩哔哩测试开发示例：客户端、服务端和网页端都有自动化与工具开发任务。可以聊发现问题和写工具的区别。')
  if (arts && !roles.length) examples.push('刚才这些工作都可以先放下。听清学生最想避开的日常，再换行业或换一种分工。')
  if (!arts && !roles.length) examples.push('先问这门专业里最熟悉的一门课。结合课程成果讲本专业对口、上下游协作和跨行业三类岗位，挑最贴近的两类展开。')
  const stage = /大一|大二|一年级|二年级/.test(grade) ? '先聊课程里喜欢的环节和分流选择，允许方向继续变化。'
    : /大三|三年级/.test(grade) ? '把暑期、推免或备考准备和秋招放在同一张时间表上，问清最怕错过哪个窗口。'
    : /大四|毕业|大五|四年级/.test(grade) ? '先问手里还有哪些录用或升学机会、哪天要答复，再谈取舍。'
    : '先问离毕业还有多久，最近要做哪个决定。'
  const routes = ['先看第一份工作能接触到什么业务，再看你最想保留哪些选择。']
  if (/考研|保研|推免|国内读研/.test(text))
    routes.push('本科入职后能做哪部分？比较备考和秋招的时间冲突，再看研究生训练能补哪一块。')
  if (/留学|出国|海外读研|海外升学|港澳|香港|港研|港校|港硕|澳门|国外读研|英国|新加坡/.test(text))
    routes.push('读完想在哪工作？把课程、导师项目、语言、总预算和少工作几年的成本放在一起谈。港澳和海外项目按具体学校区分。')
  if (/编制|考编|事业单位|考公|公务员|教编/.test(text))
    routes.push(arts ? '如果都能留在同一座城市，你更愿意每天备课带班，还是跟不同部门确认材料和进度？公务员、事业单位和学校招聘各有条件。' : '想留下来，还是喜欢具体的工作？把公务员、事业单位和学校招聘分开讲，先弄清目标地区和岗位职责。')
  if (/教师|师范|教编|法考|律师/.test(text))
    routes.push(arts ? '拿到资格以后，你最想在哪类单位做什么？当地当年的招聘还会看专业、学段或具体岗位要求。' : '把取得资格和获得岗位拆开。追问拿证后最愿意做哪一部分工作，报考条件看当地当年公告。')
  if (arts?.route) routes.push(arts.route)
  return {
    subject, code, field, stage, roles, routes, examples, questions:arts?.questions, comparison:arts?.comparison,
    tradeoff:`${city ? '先确认是否想留在'+city+'。' : '先问能接受哪些城市。'}比较同城同届的底薪、浮动部分、房租、通勤和忙季。竞争看招聘对象和筛选环节，别用个别高薪代表应届行情。`,
    links:[...(arts?.links || []), ...references.filter(([pattern])=>pattern.test(text+' '+grade+' '+roles.map(r=>r.title).join(' '))).map(([,label,url])=>({label,url}))],
  }
}
