import { student } from '../knowledge-base/student/manifest.mjs'
import { product } from '../knowledge-base/product/manifest.mjs'
import { career } from '../knowledge-base/career/manifest.mjs'
import { profileFromForm } from './career-knowledge/profile.mjs'

export const agents = { student_reply: student, product_consultation: product, career_script: career }

export function profileFor(mode, form) {
  if (mode === 'career_script') return profileFromForm(form)
  const facts = form.salesContext?.facts ?? {}
  return {
    major: String(facts.major?.value || form.major || ''),
    direction: facts.targetRole?.value || '',
    experience: facts.experience?.value || '',
    question: form.studentMessage || '',
  }
}

// Without a form, list the full inventory for maintenance and offline inspection.
export function filesFor(mode, form) {
  const agent = agents[mode]
  if (!Object.hasOwn(agents, mode)) throw new Error('未知的工作台入口')
  if (!form) return [...new Set([...bundleFiles(mode), ...agent.references])]
  const profile = profileFor(mode, form)
  const text = [
    profile.major, profile.direction, profile.question, profile.experience, profile.answer,
    form.teacherNotes, form.selection, form.city, form.background, form.basicSituation, form.focus,
    ...(Array.isArray(form.replies) ? form.replies : []),
    mode === 'product_consultation' ? form.product : '',
  ].filter(value => typeof value === 'string').join(' ')
  const topics = agent.select(text, form)
  return [...new Set([...agent.core, ...topics.flatMap(key => agent.topics[key])])]
}

export function bundleFiles(mode) {
  const {core, topics} = agents[mode]
  return [...new Set([...core, ...Object.values(topics).flat()])]
}

export function assembleKnowledge(files, documents) {
  const text = files.map(file => {
    if (!documents[file]) throw new Error('缺少知识原稿 ' + file)
    return `\n--- ${file} ---\n${documents[file]}`
  }).join('\n')
  return {files, text}
}
