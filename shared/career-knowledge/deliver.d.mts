export function deliverCareer(form: Record<string, unknown>, action?: string, previous?: string): {
  recommended_reply: string
  coach: string
  execution_path: string
  internal_analysis: Record<string, unknown>
  facts_used: string[]
  uncertain_items: string[]
  [key: string]: unknown
}
export function careerForm(form: Record<string, unknown>): Record<string, unknown>
export function careerInstruction(form: Record<string, unknown>, action: string): string
