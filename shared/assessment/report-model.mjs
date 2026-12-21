import { REPORT_GROUPS, interpretDimension } from './report-interpretation.mjs'

export const REPORT_TEMPLATE_VERSION = 'depin-assessment-report-a-v1'
export const REPORT_SCORE_VERSION = 'depin-standard-104-v1.0'
export const REPORT_SCALE = '0–100 分为本次作答展示分'

const list = items => items.map(item => `${item.name}（${item.score} 分）`).join('、')
const names = items => items.map(item => item.name).join('、')
const joined = items => items.length === 2 ? items.map(item=>item.name).join('与') : names(items)

function rank(items) {
  const ordered = [...items].sort((a, b) => b.score - a.score)
  const levels = []
  for (const item of ordered) {
    const last = levels.at(-1)
    if (last?.[0].score === item.score) last.push(item)
    else levels.push([item])
  }
  return levels
}

function summarize(section, levels) {
  const first = levels[0]
  const high = first[0].score
  const equal = levels.length === 1
  const highText = equal ? `本组各维度均为 ${high} 分，呈现同分轮廓。` :
    first.length > 1 ? `${joined(first)}均为 ${high} 分，并列本组最高。` :
      `${first[0].name}（${high} 分）是本组得分最高的维度。`
  if (equal) {
    const context = section === 'RIASEC' ? '各类活动的整体兴趣得分一致。' :
      section === 'BIG5' ? '各项人格特质描述的总体认同得分一致。' : '各项工作价值的总体重视程度得分一致。'
    return { overview: highText, summary: highText + context }
  }
  const next = levels[1]
  if (section === 'RIASEC') {
    const selected = []
    for (const level of levels) {
      selected.push(...level)
      if (selected.length >= 3) break
    }
    const unambiguous = selected.length === 3 && levels.slice(0, 3).every(level => level.length === 1)
    const lead = unambiguous ? `前三项依次为${list(selected)}，呈现 ${selected.map(item=>item.code).join('')} 的前三维兴趣组合。` :
      `${highText}随后得分为${list(next)}。`
    const focus = selected.map(item=>item.focus).join('、')
    const low = levels.at(-1)
    return { overview: unambiguous ? `${selected.map(item=>item.code).join('')} 兴趣组合：${names(selected)}，反映对${focus}的活动偏好。` : highText,
      summary: `${lead}这些维度分别关注${focus}。本组最低得分为${list(low)}，呈现不同活动类型之间的兴趣差异。` }
  }
  if (section === 'BIG5') {
    const selected = []
    for (const level of levels) {
      selected.push(...level)
      if (selected.length >= 3) break
    }
    const focus = selected.map(item=>item.focus).join('、')
    return { overview: `${names(selected)}在本组自评中相对靠前。`,
      summary: `${highText}${list(selected)}在本组相对靠前，分别反映对${focus}等特质描述的认同情况。五个维度分别描述不同的行为方式与情绪体验。` }
  }
  const emphasis = high > 85 ? (first.length === 2 ? '这两类工作条件在本次作答中均受到高度重视。' : '这些工作条件在本次作答中均受到高度重视。') : '这些工作条件在本次作答中得到相同的重视程度。'
  const focus = first.map(item=>item.focus)
  const detail = first.map(item=>`${item.name}关注${item.focus}。`).join('')
  const nextReading = next[0].score >= 65 ? `${list(next)}，反映其也较为重视${next.map(item=>item.focus).join('、')}。` : `${list(next)}位于下一得分层次，关注${next.map(item=>item.focus).join('、')}。`
  return { overview: `${highText}反映本次答卷对${focus.join('、')}的重视程度。`,
    summary: `${highText}${detail}${first.length > 1 ? emphasis : ''}${nextReading}` }
}

function profileText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '—'
}

// Reads the stored measurement only. No draft, career intention, raw answers,
// access code or model request enters the view model.
export function buildAssessmentReport(record) {
  if (!record?.result || record.result.version !== REPORT_SCORE_VERSION) {
    throw new Error('assessment_report_version_unavailable')
  }
  const groups = REPORT_GROUPS.map(group => {
    const items = group.dimensions.map(dimension => {
      const score = record.result.scores?.[group.section]?.[dimension.code]
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) {
        throw new Error('assessment_report_score_unavailable')
      }
      return { ...dimension, score, reading: interpretDimension(group.section, dimension, score) }
    })
    const levels = rank(items)
    const { dimensions, ...metadata } = group
    return { ...metadata, items, highScore:levels[0][0].score, highNames:levels[0].map(item=>item.name),
      ...summarize(group.section, levels) }
  })
  const p = record.profile ?? {}
  return { version:REPORT_TEMPLATE_VERSION, scoreVersion:record.result.version,
    profile:{ name:profileText(p.name), major:profileText(p.major), grade:profileText(p.grade) },
    completion: Object.keys(record.answers ?? {}).length, total:104, scale:REPORT_SCALE, groups }
}
