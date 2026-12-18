import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const assessmentFiles = [
  'knowledge-base/assessment/interpretation.md',
  'knowledge-base/assessment/report.md',
  'assessment/knowledge/00_知识树与导航.md',
  'assessment/knowledge/01_计分规则与加权探索优先级.md',
  'assessment/knowledge/02_量表依据与证据边界.md',
  'assessment/knowledge/03_解读流程与报告规则.md',
  'assessment/knowledge/04_岗位证据库规则.md',
  'knowledge-base/assessment/counselor-prompt/career-counselor.md',
  'knowledge-base/assessment/dialogue-strategy/behaviors.md',
  'knowledge-base/assessment/probe-strategy/probes.md',
  'knowledge-base/assessment/counseling-reasoning/taxonomy.md',
  'knowledge-base/assessment/quality-evaluation/rubric.md',
]

const blocked = /agent\/(?:knowledge|system|examples)\/|pricing|products\.md|_local_inputs|private-job/i

export async function loadAssessmentKnowledge() {
  if (assessmentFiles.some(file => blocked.test(file))) throw new Error('测评知识路径越界')
  const parts = []
  for (const file of assessmentFiles) {
    parts.push(`\n--- ${file} ---\n${await fs.readFile(path.join(root, file), 'utf8')}`)
  }
  const text = parts.join('\n')
  if (/24800|32800|99 元|agent\/knowledge\/pricing/.test(text)) throw new Error('测评知识包含有销售定价')
  return { files: assessmentFiles, text }
}
