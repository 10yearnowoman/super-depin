const salesFixed = [
  'agent/system/identity.md',
  'agent/system/rules.md',
  'agent/system/workflow.md',
  'agent/system/output_style.md',
  'agent/system/boundaries.md',
  'agent/system/mode_router.md',
  'agent/system/sales_boundaries.md',
]
const careerFixed = [
  'agent/system/identity.md',
  'agent/system/workflow.md',
  'agent/system/output_style.md',
  'agent/system/boundaries.md',
  'agent/system/mode_router.md',
]

export const byMode = {
  student_reply: ['agent/knowledge/student_segmentation.md', 'agent/knowledge/resume_analysis.md', 'agent/knowledge/career_direction.md', 'agent/examples/01_resume_diagnosis.md', 'agent/examples/04_non_core_opening.md'],
  product_consultation: ['agent/knowledge/products.md', 'agent/knowledge/pricing.md', 'agent/knowledge/internship_services.md', 'agent/knowledge/career_coaching.md', 'agent/knowledge/fulltime_job_matching.md', 'agent/knowledge/aftersales_rules.md', 'agent/examples/05_process_price_fit.md', 'agent/examples/08_internship_matching.md', 'agent/examples/11_aftersales_handoff.md', 'agent/examples/12_pricing_response.md'],
  career_script: [
    'agent/knowledge/student_segmentation.md',
    'agent/knowledge/resume_analysis.md',
    'agent/knowledge/call_diagnostic.md',
    'knowledge-base/assessment/interpretation.md',
    'knowledge-base/assessment/report.md',
    'knowledge-base/assessment/counselor-prompt/career-counselor.md',
    'knowledge-base/assessment/dialogue-strategy/behaviors.md',
    'knowledge-base/assessment/probe-strategy/probes.md',
    'knowledge-base/assessment/counseling-reasoning/taxonomy.md',
    'knowledge-base/assessment/quality-evaluation/rubric.md',
  ],
}

export function filesFor(mode) {
  const fixed = mode === 'career_script' ? careerFixed : salesFixed
  return [...new Set([...fixed, ...(byMode[mode] || [])])]
}
