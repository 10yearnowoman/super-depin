import questionBank from '../../assessment/student-source/questions.server.json' with { type: 'json' }

export const INSTRUMENT_VERSION = 'depin-standard-104-v1.0'
export const SCORE_VERSION = 'depin-standard-104-v1.0'

const questions = questionBank.questions
const dimensionOrder = {
  RIASEC: ['R', 'I', 'A', 'S', 'E', 'C'],
  BIG5: ['E', 'A', 'C', 'N', 'O'],
  VALUES: ['TF', 'GM', 'AU', 'SE', 'EC', 'SV', 'CH', 'LS'],
}

if (questions.length !== 104 || new Set(questions.map(question => question.id)).size !== 104) {
  throw new Error('assessment_question_bank_invalid')
}

export function scoreAssessment(answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    throw new TypeError('assessment_answers_invalid')
  }
  const keys = Object.keys(answers)
  if (keys.length !== questions.length || questions.some(question => !Object.hasOwn(answers, question.id))) {
    throw new RangeError('assessment_answers_incomplete')
  }
  for (const question of questions) {
    const answer = answers[question.id]
    if (!Number.isInteger(answer) || answer < 1 || answer > 5) {
      throw new RangeError('assessment_answer_out_of_range')
    }
  }

  const groups = new Map()
  for (const question of questions) {
    const key = `${question.section}:${question.domain}`
    const answer = question.keyed === '-' ? 6 - answers[question.id] : answers[question.id]
    const group = groups.get(key) || { sum: 0, count: 0 }
    group.sum += answer
    group.count += 1
    groups.set(key, group)
  }

  const scores = {}
  for (const [section, dimensions] of Object.entries(dimensionOrder)) {
    scores[section] = Object.fromEntries(dimensions.map(dimension => {
      const group = groups.get(`${section}:${dimension}`)
      if (!group?.count) throw new Error('assessment_score_dimension_missing')
      return [dimension, Math.round(((group.sum / group.count) - 1) * 250) / 10]
    }))
  }
  const descending = section => [...dimensionOrder[section]].sort((left, right) => scores[section][right] - scores[section][left])
  return {
    version: SCORE_VERSION,
    scores,
    r_code: descending('RIASEC').slice(0, 3).join(''),
    top_values: descending('VALUES').slice(0, 3),
  }
}
