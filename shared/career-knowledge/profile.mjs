export function profileFromForm(form = {}) {
  const situation = String(form.basicSituation || '')
  const line = (label) => {
    const match = situation.match(new RegExp(`(?:^|\\n)${label}(?:（[^）]*）)?：([^\\n]+)`))
    return match ? match[1].trim() : ''
  }
  const direction = String(form.direction || line('意向方向') || '').trim()
  const goal = String(form.goal || '').replace(/^学生自述的意向方向：/, '').trim()
  return {
    school: String(form.school || line('学校') || '').trim(),
    major: String(form.major || line('专业') || '').trim(),
    grade: String(form.grade || line('年级') || '').trim(),
    city: String(form.city || line('城市') || '').trim(),
    direction: typeof form.goal === 'string' ? goal : direction,
    experience: String(form.experience || line('经历') || form.resumeText || '').trim(),
    question: String(form.concern ?? form.question ?? '').trim(),
    goal: typeof form.goal === 'string' ? goal : direction,
    concern: String(form.concern ?? form.question ?? '').trim(),
    scores: form.scores && typeof form.scores === 'object' ? form.scores : null,
    duration: form.duration === '25' ? '25' : '30',
    durationRequested: String(form.duration || '30'),
  }
}
