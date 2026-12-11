import { brief } from './brief.mjs'

function excerpt(text, n = 55) {
  const value = String(text || '').trim().replace(/\s+/g, ' ')
  return value.length > n ? value.slice(0, n) + '…' : value
}

export function conversation(profile) {
  const { direction, experience, question, city } = profile
  const { roles, routes, comparison, questions } = brief(profile)
  const opening = question ? `你提到“${excerpt(question)}”。最近发生了什么，让你开始考虑这件事？`
    : direction ? `你在看${excerpt(direction)}，当初是哪件事让你对它有兴趣的？` : '今天聊完，你最希望自己能拿定哪个主意？'
  const past = experience ? `你写到“${excerpt(experience)}”。这里面哪一步是你自己拿的主意？`
    : '想想最近做完的一次作业。哪一部分是你主动接过来的？'
  const options = roles.map(r=>`${r.title}。比如${r.incident}。你要${r.work}。${r.cost}。`)
  const path = roles.map(r=>r.entry ? `${r.title} · 三五年后有机会${r.growth}。第一份工作最好能${r.entry}。` : `${r.title} · ${r.growth}。入门时先学会${r.work}。`).join('\n') || past
  const constraint = city ? `如果留在${excerpt(city,20)}，你每个月至少要拿到多少，才够付房租和日常开销？` : '假如有一份工作内容很喜欢，通勤却要一个半小时，你会怎么选？'
  return { opening, past, options, roles, path, routes, constraint, comparison, questions }
}

const activities = { R:'亲自动手把东西做出来', I:'找出一个问题为什么会发生', A:'用自己的方式把想法做出来', S:'帮别人弄懂一件事', E:'说服大家一起把事做成', C:'把一团乱的资料理清楚' }
export function interestLine(scores) {
  const ranking = Object.entries(scores?.RIASEC || {}).sort((a,b)=>b[1]-a[1])
  const top = ranking[0]
  if (!top || top[1] === ranking[1]?.[1]) return '有几类事情你给的分差不多。要是明天能自己挑一件事做，你会挑什么？'
  return `从你选的答案看，你可能挺喜欢${activities[top[0]]}。最近有哪次你做着做着就忘了时间？`
}

export function buildCareerScript(profile, form = {}) {
  const c = conversation(profile)
  const opening = [
    c.opening,
    c.questions && '先把职位名称放一边。毕业以后，你希望普通的一个星期怎么过？哪些事是家里人在替你担心，哪些是你自己最想要的？',
    c.past,
    '如果他说不清楚\n没关系，没在这些岗位上待过，光听名字确实很难选。咱们从你最熟悉的一件事说起。',
    profile.scores && interestLine(profile.scores),
    profile.scores && '如果他觉得不像自己\n那咱们就说你实际做过的事。上一次你主动多花了点时间，是为了把哪儿做好？',
  ]
  const roles = [
    ...(c.comparison || []),
    ...c.roles.map((r,i)=>r.day ? `咱们具体说说${r.title}。\n${r.day}\n${r.ask}` : `咱们${i?'再看看'+r.title:'先从'+r.title+'讲起'}。比如${r.incident}。这时候你得${r.work}。做久了，${r.cost}。这一部分你觉得怎么样？`),
    '听下来，有哪一段你愿意多听一点？是你喜欢做这件事，还是它的工作节奏更适合你？',
    '如果他都不喜欢\n那我们换个角度。刚才你最想跳过的那部分是什么？', c.constraint,
  ]
  const paths = [
    ...c.roles.map(r=>r.entry ? `如果更喜欢${r.title}\n如果你愿意${r.work}，也能接受${r.cost}，我会把这条路放在前面。三五年后你想${r.growth}，第一份工作或者实习，最有用的机会就是${r.entry}。\n${r.risk}` : `如果更喜欢${r.title}\n要是你喜欢的恰好是这个过程，也能接受${r.cost}，我建议把${r.title}放在前面。往后三五年，有机会${r.growth}。倒过来看，第一份工作最值得争取的是有人带着你${r.work}。你以前在哪儿接触过其中一部分？`),
    '说到读研，我想听听你的想法。你希望读完以后，能接手哪件本科毕业时还很难接到的工作？',
    ...c.routes.slice(1),
    '假如有个机会，内容你很喜欢，但要换城市，你会怎么考虑？',
    '咱们今天聊下来，你心里的顺序有没有变？还有哪件事让你拿不定主意？',
  ]
  const parts = { opening, roles, paths,
    continue:c.questions ? ['你说“'+excerpt(form.answer)+'”。那我得把刚刚讲的几条路重新排一下。',c.options[0],...paths] : ['你提到“'+excerpt(form.answer)+'”。这件事对你影响挺大。你最希望我帮你讲清哪一部分？',...paths],
    rewrite:['咱们换个角度聊。', c.options[0] || c.past, '放到你身上，你会怎么想？'],
  }
  return (parts[form.segment] || [...opening,...roles,...paths]).filter(Boolean).join('\n\n')
}

export function refineScript(script, action) {
  if (action === 'shorter') return script.split('\n\n').filter(p=>!p.startsWith('如果他') && !p.startsWith('假如有个机会')).join('\n\n')
  if (action === 'warmer') return script.replace('我建议','要我说，咱们可以').replace('临走前我想听听','咱们再聊最后一句')
  if (action === 'professional') return script.replaceAll('咱们','我们').replace('我会先从','考虑到你现在的经验，我建议先从')
  return script
}
