import fs from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const fixed = [
  'agent/system/identity.md', 'agent/system/rules.md', 'agent/system/workflow.md',
  'agent/system/output_style.md', 'agent/system/boundaries.md', 'agent/system/mode_router.md',
  'agent/system/sales_boundaries.md',
]

const modeFiles = {
  student_reply: ['agent/knowledge/student_segmentation.md', 'agent/knowledge/resume_analysis.md', 'agent/knowledge/career_direction.md', 'agent/examples/01_resume_diagnosis.md', 'agent/examples/04_non_core_opening.md'],
  product_consultation: ['agent/knowledge/products.md', 'agent/knowledge/pricing.md', 'agent/knowledge/internship_services.md', 'agent/knowledge/career_coaching.md', 'agent/knowledge/fulltime_job_matching.md', 'agent/knowledge/aftersales_rules.md', 'agent/examples/05_process_price_fit.md', 'agent/examples/08_internship_matching.md', 'agent/examples/11_aftersales_handoff.md', 'agent/examples/12_pricing_response.md'],
  career_script: ['agent/knowledge/student_segmentation.md', 'agent/knowledge/resume_analysis.md', 'agent/knowledge/career_direction.md', 'agent/knowledge/global_education_and_roles.md', 'agent/knowledge/call_diagnostic.md', 'agent/knowledge/career_coaching.md', 'agent/examples/02_phone_script.md', 'agent/examples/03_make_it_oral.md', 'agent/examples/07_resume_service_transition.md'],
}

const forbidden = ['INTERNAL_RESTRICTED_KNOWLEDGE.md', 'MIGRATION_REPORT.md', 'SECOND_STAGE_REVIEW.md', 'agent/knowledge/deprecated_facts.md']

export async function loadKnowledge(mode) {
  const files = [...fixed, ...modeFiles[mode]]
  if (files.some((file) => forbidden.some((blocked) => file.includes(blocked)) || file.includes('migration/'))) throw new Error('运行时知识白名单阻止了非公开文件')
  const unique = [...new Set(files)]
  const entries = await Promise.all(unique.map(async (file) => [file, await fs.readFile(path.join(root, file), 'utf8')]))
  return { files: unique, text: entries.map(([file, text]) => `\n--- ${file} ---\n${text}`).join('\n') }
}
