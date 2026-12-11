import { cards, sources } from './arts-cards.mjs'
import { questions } from './arts-questions.mjs'
import { scenes, signals } from './arts-scenes.mjs'

function trackFor(subject, code = '') {
  if (/^0503/.test(code) || /新闻|传播学|网络与新媒体|广告学|新传|数字出版/.test(subject)) return 'media'
  if (/^0502/.test(code) || /英语|日语|法语|俄语|德语|翻译|外语|西班牙语/.test(subject)) return 'languages'
  if (/^0501/.test(code) || /中文|汉语|中国文学|中国语言|泛文科/.test(subject)) return 'chinese'
}

// Answers supersede earlier preferences. Keep only editorial data in the model's system message.
function preferences(parts) {
  const choices = new Map()
  for (const part of parts) {
    if (typeof part !== 'string') continue
    for (const clause of part.split(/[,，。；;！\n]|但是|不过|反而|更想|改成|改做|还是想/)) {
      for (const [key, pattern] of Object.entries(signals)) {
        const hit = clause.match(pattern)
        if (!hit) continue
        const before = clause.slice(0,hit.index)
        const after = clause.slice(hit.index + hit[0].length)
        const reject = /(?:不想|不要|不考虑|不喜欢|不愿意|排除|放弃|讨厌|抗拒|不接受|不做|不当|不去|不打算).{0,7}$/.test(before)
          || /^(?:我)?(?:不喜欢|不考虑|不适合我|不想做)/.test(after)
        choices.delete(key)
        choices.set(key,!reject)
      }
    }
  }
  return choices
}

const priorities = {
  chinese: [/都行|不知道/,/爸妈|家里|父母|考编/,/工资|收入|上限/,/上岸|教师|教书/,/综合岗|文秘/],
  media: [/创意|改稿/,/大厂|小公司/,/面试|阅读/,/读研|考研/,/裁员|预算/],
  languages: [/英语|展会/,/利润|退货|店铺/,/读研|成本|预算/,/英国/,/续约|开发|老客户/],
}

export function artsPreparation(profile, base) {
  const track = trackFor(base.subject,base.code)
  if (!track) return
  const {direction,question,experience,answer,city,replies = []} = profile
  const history = Array.isArray(replies) ? replies.filter(r=>typeof r==='string') : []
  const preferencesByRole = preferences([experience,question,direction,...history,answer])
  const recent = answer || history.at(-1) || [direction,question].filter(Boolean).join(' ')
  if (track!=='chinese' && !/语文老师|语文教师/.test(recent)) preferencesByRole.delete('teacher')
  const explicit = [...preferencesByRole].reverse().filter(([,yes])=>yes).map(([key])=>key)
  // Respect a concrete career outside the handbook, including journalism and translation.
  const outside = /程序员|开发工程师|软件开发|编程|法考|律师|金融|会计|审计|记者|采访编辑|视频编导|口译|笔译|本地化|英语老师|英语教师|外语教师|数学教师/
  if (outside.test(recent) && !/不想|不做|放弃/.test(recent)) return
  const scene = scenes[track]
  const defaults = track === 'chinese' && /出版社|出版|学术|文献/.test([direction,question,recent].join(' '))
    ? ['editor','academic','teacher'] : scene.roles
  const keys = [...new Set([...explicit,...defaults])].filter(key=>preferencesByRole.get(key)!==false).slice(0,3)
  const roles = keys.map(key=>cards[key])
  const sharedScene = scene.roles.every(key=>keys.includes(key))
  const mediaPair = keys.includes('copy') && keys.includes('account')
  const canUseRoute = defaults.some(key=>keys.includes(key)) && !defaults.some(key=>preferencesByRole.get(key)===false)
  const links = new Set(roles.flatMap(r=>r.refs))
  if (keys.includes('editor')) links.add(21)
  if (keys.includes('trade')) links.add(22)
  const text = [question,direction,city,...history,answer].join(' ')
  const examples = sharedScene ? [scene.scene,scene.choice] : []
  if (mediaPair && !sharedScene) examples.push('音乐节上，文案想让室友互相选歌。客户执行要算，只有一个试听位，每组三分钟，一小时最多接待四十人。你想把点子讲给客户听，还是想把场地和预算谈妥？')
  if (track==='chinese' && keys.includes('teacher') && /考编|编制|父母|家里/.test(text)) examples.push(scene.pivot)
  if (track==='media' && /大厂|品牌策略|头部品牌/.test(text)) examples.push(scene.pivot)
  if (track==='languages' && keys.includes('success') && /客户|外贸|展会|销售/.test(text)) examples.push(scene.pivot)
  if (keys.includes('editor') && keys.includes('academic')) {
    examples.push('同样想做编辑，先问他更愿意把一页教辅讲清楚，还是花一下午核一条脚注。研究生学历和学科要求分开看，读任意中文硕士未必符合那份人文编辑招聘。')
  }
  if (keys.includes('trade')) examples.push('深圳领秀环球的这则外贸招聘，月薪栏和底薪是两个数。假设每月开支 4,600 元，即使按 4,500 元底薪，没拿提成时也还差 100 元，个人扣款另算。')
  if (/香港|港硕|港校|港研|港浸会/.test(text) && /研|硕|留学|学费|升学/.test(text)) {
    links.add(15)
    examples.push('以香港浸会大学传播学文学硕士 2027 年 9 月入学为例，全日制一年学费 18 万港币。仅作算例，若总预算 20 万人民币、假设 1 港币折 0.9 元人民币，扣学费后剩 3.8 万人民币，还要付住宿和生活费。不要把示例预算、汇率或项目当成学生情况。')
  }
  const prompts = questions[track].map((item,i)=>({...item,priority: priorities[track][i].test(recent)?2:priorities[track][i].test(text)?1:0}))
    .sort((a,b)=>b.priority-a.priority)
  return {
    field:scene.field, roles, examples, route:canUseRoute ? scene.route : '',
    comparison:sharedScene ? [scene.scene,scene.choice] : [],
    questions:prompts.map(({question,reply})=>({question,reply})),
    links:[...links].map(n=>sources[n]),
  }
}
