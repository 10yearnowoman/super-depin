export function profileFromForm(form = {}) {
  const situation = String(form.basicSituation || '')
  const line = (label) => {
    const match = situation.match(new RegExp(`(?:^|\\n)${label}(?:（[^）]*）)?：([^\\n]+)`))
    return match ? match[1].trim() : ''
  }
  // Standalone teacher input is often a sentence, unlike a structured assessment profile.
  const artsMajor = situation.match(/汉语言文学|汉语国际教育|中文系|新闻学|广告学|传播学|网络与新媒体|商务英语|英语专业|英语系|翻译专业/)?.[0]
  const direction = String(form.direction || line('意向方向') || '').trim()
  const goal = String(form.goal || '').replace(/^学生自述的意向方向：/, '').trim()
  return {
    school: String(form.school || line('学校') || '').trim(),
    major: String(form.major || line('专业') || artsMajor || '').trim(),
    grade: String(form.grade || line('年级') || '').trim(),
    city: String(form.city || line('城市') || '').trim(),
    direction: goal || direction,
    experience: String(form.experience || line('经历') || form.resumeText || '').trim(),
    question: String(form.concern || form.question || '').trim(),
    goal: goal || direction,
    concern: String(form.concern || form.question || '').trim(),
    replies: Array.isArray(form.replies) ? form.replies.filter(value=>typeof value==='string').slice(-8) : [],
    answer: String(form.answer || '').trim(),
    scores: form.scores && typeof form.scores === 'object' ? form.scores : null,
    duration: form.duration === '25' ? '25' : '30',
    durationRequested: String(form.duration || '30'),
  }
}
