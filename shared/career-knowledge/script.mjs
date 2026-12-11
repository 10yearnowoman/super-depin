// Local conversation examples for workspaces without a model key.
// Choose topics from the student's words. Scores only enter the short discussion.
const examples = [
  [/开发|小程序|编程|计算机|软件|代码/, '软件开发', '把一个小功能从头做到能用', '如果程序又报错了，你会想把原因找出来，还是觉得这事交给别人就好？', '找一个用起来别扭的小功能，改一次，让同学上手试试，记下他还会在哪儿卡住'],
  [/采访|记者|校刊|媒体|新闻|编导|剪辑/, '采访编辑', '约人、追问，再从录音里选出值得写的几句话', '聊完还要回去听录音、删掉大半素材，你还愿意接着干吗？', '约同学聊十分钟，把录音整理成一篇三百字的人物小稿，请对方读完挑一处没说清的地方'],
  [/机械|机构模型|制图/, '机械设计', '把想法画成零件图，再根据装配情况改尺寸', '装不上要回头改图的时候，你愿意自己找出是哪儿差了一点吗？', '选一件手边的小物件，画出两个零件怎么装在一起，请同学照图讲一遍装配顺序'],
  [/运营|社群|公众号/, '内容运营', '选题、发布，再看读者在哪一步离开', '一篇文章没人点开，你最想先弄明白什么？', '挑一篇旧推文，给它写两个标题，分别问三位目标读者愿意点哪个、为什么'],
  [/数据分析|统计|报表/, '数据分析', '整理数据，找出一个变化为什么发生', '如果两份表里的数对不上，你会从哪儿查起？', '挑一份公开数据，做一张能回答具体问题的图，找同学说说他从图上读出了什么'],
  [/产品经理|产品设计|用户研究/, '产品工作', '听用户说哪里不方便，再决定先改哪一步', '如果只能改一个地方，你想听谁的意见？', '请两个人演示同一个操作，记下他们在哪一步停住，画一版改法再请他们试一次'],
  [/视觉|平面|插画|海报/, '视觉设计', '把信息排清楚，再按读者的反馈修改', '别人看不懂你最喜欢的部分，你会怎么改？', '挑一张活动海报重排一次，让同学看五秒，说出活动时间和地点'],
]

function excerpt(text, n = 55) {
  const value = String(text || '').trim().replace(/\s+/g, ' ')
  return value.length > n ? value.slice(0, n) + '…' : value
}

export function conversation(profile) {
  const { direction, experience, question, city, major } = profile
  const topics = new Set()
  for (const field of [question, direction, experience, major]) {
    for (const item of examples) if (item[0].test(field || '')) topics.add(item)
  }
  const [first, second] = [...topics]
  const opening = question ? `你提到“${excerpt(question)}”。最近发生了什么，让你开始考虑这件事？`
    : direction ? `你在看${excerpt(direction)}，当初是哪件事让你对它有兴趣的？` : '今天聊完，你最希望自己能拿定哪个主意？'
  const past = experience ? `你写到“${excerpt(experience)}”。这里面哪一步是你自己拿的主意？`
    : '想想最近做完的一次作业。哪一部分是你主动接过来的？'
  const options = [first,second].filter(Boolean).map(([,name,work]) => `${name}里常有件事要做，就是${work}。`)
  const priority = [first, second].find(item => item && item[0].test(experience || ''))
  const reason = priority ? `我会先从${priority[1]}试起。你提到的经历可以拿来讲，面试时就能具体说清楚你改了什么、为什么这么改。`
    : first ? `我建议先花一个晚上试试${first[1]}。如果连着做两次都觉得烦，先别急着花一个学期准备。`
    : '我会先挑一个能用现有作业试一试的方向。先做一回，你就知道自己还想不想花更多时间学。'
  const task = (priority || first)?.[4] || `找一条${excerpt(direction || major || '感兴趣的',22)}相关的实习，把第一项工作用一份旧作业做一遍，请同学挑一处看不明白的地方`
  const alternate = second && (second === priority ? first : second)
  const review = alternate ? `如果你只喜欢最后出成果那一刻，下周再试一次${alternate[1]}里的日常工作，比较哪件事你还愿意做第二遍。` : '下周把第一版和改过的那版放一起看，挑出你愿意继续练的部分，找一份经常能做这件事的实习。'
  const constraint = city ? `如果留在${excerpt(city,20)}，你每个月至少要拿到多少，才够付房租和日常开销？` : '假如有一份工作内容很喜欢，通勤却要一个半小时，你会怎么选？'
  return { opening, past, options, first, second, reason, task, review, constraint }
}

const activities = { R:'亲自动手把东西做出来', I:'找出一个问题为什么会发生', A:'用自己的方式把想法做出来', S:'帮别人弄懂一件事', E:'说服大家一起把事做成', C:'把一团乱的资料理清楚' }
export function interestLine(scores) {
  const ranking = Object.entries(scores?.RIASEC || {}).sort((a,b)=>b[1]-a[1])
  const top = ranking[0]
  if (!top || top[1] === ranking[1]?.[1]) return '有几类事情你给的分差不多。要是明天能自己挑一件事做，你会挑什么？'
  return `从你选的答案看，你可能挺喜欢${activities[top[0]]}。最近有哪次你做着做着就忘了时间？`
}

export function buildCareerScript(profile) {
  const c = conversation(profile)
  return [
    c.opening,
    profile.scores && interestLine(profile.scores),
    profile.scores && '如果他觉得不像自己\n那咱们就说你实际做过的事。上一次你主动多花了点时间，是为了把哪儿做好？',
    c.past,
    '如果他说“都是大家一起做的”\n那我换个问法。假如那天你没去，组里哪件事可能就没人接了？',
    '如果他能说出一个细节\n你当时是怎么想到这么做的？',
    profile.duration === '30' && '你刚刚说的这件事，跟你原先想象的工作有什么不一样？',
    ...[c.first,c.second].filter(Boolean).map((item,i)=> c.options[i]+'\n'+item[3]),
    '如果他说做起来挺累\n刚学的时候卡住确实难受。假设现在已经做得很熟了，你还愿意每天花两三个小时做这个吗？',
    c.constraint,
    profile.duration === '30' && '假如有个机会，钱正好够，但跟你想学的东西关系不大，你愿意先去吗？',
    c.reason,
    '要是我漏掉了一个对你很重要的条件，你最想补充哪一点？',
    `咱们把这周的事定小一点。你先${c.task}。这周哪天能腾出这个时间？`,
    `下周咱们就看你做出来的东西。${c.review}`,
    '临走前我想听听，你打算从哪一步开始？',
  ].filter(Boolean).join('\n\n')
}

export function refineScript(script, action) {
  if (action === 'shorter') return script.split('\n\n').filter(p=>!p.startsWith('如果他') && !p.startsWith('假如有个机会')).join('\n\n')
  if (action === 'warmer') return script.replace('我建议','要我说，咱们可以').replace('临走前我想听听','咱们再聊最后一句')
  if (action === 'professional') return script.replaceAll('咱们','我们').replace('我会先从','考虑到你现在的经验，我建议先从')
  return script
}
