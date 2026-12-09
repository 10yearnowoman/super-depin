import type { Brain, SalesContext } from '../shared/sales.mjs'
export type TaskMode = 'student_reply' | 'product_consultation' | 'career_script'
export type RefinementAction = 'regenerate' | 'warmer' | 'professional' | 'shorter' | 'reanalyze'

export type FormState = {
  salesContext: SalesContext
  studentMessage: string
  previousChat: string
  background: string
  teacherNotes: string
  product: string
  firstInquiry: boolean
  explicitPriceFollowup: boolean
  nextStep: string
  basicSituation: string
  resumeText: string
  goal: string
  concern: string
  duration: string
  focus: string
  school?: string
  major?: string
  grade?: string
  city?: string
  direction?: string
  experience?: string
  question?: string
  scores?: Record<string, Record<string, number>>
}

export type Analysis = {
  student_type: string
  current_stage: string
  core_need: string
  missing_information: string[]
  risk_flags: string[]
  reply_goal: string
  manual_review_required: boolean
  manual_review_reason: string
  product_fit?: string
  quote_status?: string
  service_scope?: string
  key_limits?: string[]
}

export type Result = {
  model_commentary?: string
  sales_brain?: Brain
  execution_mode?: string
  task_mode: TaskMode
  internal_analysis: Analysis
  recommended_reply: string
  facts_used: string[]
  uncertain_items: string[]
  demo_mode: boolean
  probe_log?: unknown
  quality_review?: unknown
  execution_path?: string
  model_call_made?: boolean
  model_error?: string
  catalog_status?: string
  request_id: string
  locked_snapshot?: string
}
