export function deliverCareer(form: Record<string, unknown>, action?: string, previous?: string): {
  recommended_reply: string
  probe_log: unknown
  quality_review: unknown
  execution_path: string
  internal_analysis: Record<string, unknown>
  facts_used: string[]
  uncertain_items: string[]
  [key: string]: unknown
}
export function profileFromForm(form: Record<string, unknown>): Record<string, unknown>
export function runProbes(profile: Record<string, unknown>): { logs: unknown[]; decision: string; selected: string[] }
export function careerForm(form: Record<string, unknown>): Record<string, unknown>
export function careerInstruction(form: Record<string, unknown>, action: string): string
