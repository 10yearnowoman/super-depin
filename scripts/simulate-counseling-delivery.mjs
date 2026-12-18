import fs from 'node:fs'
import questionBank from '../shared/assessment/question-bank.mjs'
import { scoreAssessment } from '../shared/assessment/scoring.mjs'
import { buildCareerReport } from '../shared/career-knowledge/report.mjs'
import { deliverCareer } from '../shared/career-knowledge/deliver.mjs'
import { filesFor } from '../shared/runtime-knowledge-manifest.mjs'

function answersFor(high) {
  const answers = {}
  for (const question of questionBank.questions) {
    const wanted = high.has(`${question.section}:${question.domain}`)
    answers[question.id] = wanted ? (question.keyed === '-' ? 1 : 5) : (question.keyed === '-' ? 5 : 2)
  }
  return answers
}

const profiles = [
  {
    school: '合成大学', major: '计算机科学与技术', grade: '大三', city: '杭州',
    direction: '软件开发', experience: '写过课程里的小程序',
    question: '软件开发和校园媒体，我该怎么取舍', duration: '30',
    high: ['RIASEC:I', 'RIASEC:C', 'BIG5:C', 'VALUES:TF'],
  },
  {
    school: '合成大学', major: '机械工程', grade: '大三', city: '',
    direction: '机械设计', experience: '做了机构模型',
    question: '我想先把机械相关技能积累扎实', duration: '30',
    high: ['RIASEC:R', 'BIG5:C', 'VALUES:SE'],
  },
  {
    school: '合成大学', major: '汉语言文学', grade: '大二', city: '成都',
    direction: '', experience: '在校刊写过稿',
    question: '这个专业之后的发展路径怎么分段', duration: '25',
    high: ['RIASEC:A', 'RIASEC:S', 'BIG5:O', 'VALUES:LS'],
  },
]

const bundle = fs.readFileSync(new URL('../functions/_generated/runtime-knowledge.ts', import.meta.url), 'utf8')
const cases = fs.readFileSync(new URL('../knowledge-base/assessment/counseling-cases/depin-adapted.jsonl', import.meta.url), 'utf8').trim().split('\n').map(line => JSON.parse(line))
const manifest = JSON.parse(fs.readFileSync(new URL('../knowledge-base/assessment/counseling-cases/screen-manifest.json', import.meta.url), 'utf8'))
const strategy = JSON.parse(fs.readFileSync(new URL('../knowledge-base/assessment/dialogue-strategy/psydt-strategy.json', import.meta.url), 'utf8'))
const forbiddenKeys = ['answer_body', 'question_body', 'answerer_id', 'answerer_location', 'asker_author_id', 'asker_location']

const deliveries = profiles.map(profile => {
  const { high, ...form } = profile
  const scored = scoreAssessment(answersFor(new Set(high)))
  const delivered = deliverCareer({ ...form, scores: scored.scores })
  const report = buildCareerReport({ profile: form, result: scored })
  return {
    input: form,
    score_version: scored.version,
    r_code: scored.r_code,
    top_values: scored.top_values,
    execution_path: delivered.execution_path,
    probe_decision: delivered.probe_decision,
    probe_log: delivered.probe_log,
    quality_review: delivered.quality_review,
    recommended_reply: delivered.recommended_reply,
    report_sections: report.sections,
  }
})

const payload = {
  generated_at: new Date().toISOString(),
  execution_path: 'no_api_key_deterministic',
  deepseek_key_present: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
  runtime: {
    career_files: filesFor('career_script'),
    product_has_assessment_path: filesFor('product_consultation').some(file => file.startsWith('knowledge-base/assessment/')),
    student_has_career_direction: filesFor('student_reply').includes('agent/knowledge/career_direction.md'),
    career_has_career_direction: filesFor('career_script').includes('agent/knowledge/career_direction.md'),
    career_has_pricing: filesFor('career_script').includes('agent/knowledge/pricing.md'),
    bundle_contains_counselor_prompt: bundle.includes('"knowledge-base/assessment/counselor-prompt/career-counselor.md":'),
    bundle_contains_opening_segment: bundle.includes('开场与学生情况分析'),
  },
  cases: {
    adapted_rows: manifest.adapted_rows,
    decisions: manifest.decisions,
    domains: manifest.domains,
    source_commit: manifest.source_commit,
    forbidden_keys_present: cases.some(row => forbiddenKeys.some(key => Object.hasOwn(row, key))),
  },
  psydt: {
    dialogues_scanned: strategy.dialogues_scanned,
    utterance_text_imported: strategy.utterance_text_imported,
    privacy_pattern_hits: strategy.privacy_pattern_hits,
    clinical_keyword_hits: strategy.clinical_keyword_hits,
    topics_scanned: strategy.topics_scanned,
    excluded_corpora: strategy.excluded_corpora,
  },
  deliveries,
}

const output = `${JSON.stringify(payload, null, 2)}\n`
fs.writeFileSync('/tmp/counseling-simulations.json', output)
for (const delivery of deliveries) {
  const gates = delivery.quality_review.gates.filter(entry => entry.result !== '通过').map(entry => entry.name)
  console.log(delivery.input.major, delivery.execution_path, delivery.probe_decision, delivery.r_code, 'failed_gates', gates.join(',') || 'none', 'chars', delivery.recommended_reply.length)
}
console.log('wrote /tmp/counseling-simulations.json', output.length)
