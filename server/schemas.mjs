import { z } from 'zod'

export const taskModes = ['student_reply', 'product_consultation', 'career_script']
export const requestSchema = z.object({
  mode: z.enum(taskModes),
  form: z.record(z.any()),
  action: z.enum(['regenerate', 'warmer', 'professional', 'shorter', 'reanalyze']).default('reanalyze'),
  snapshot: z.any().optional(),
})

const analysisSchema = z.object({
  student_type: z.string().default('待判断'),
  current_stage: z.string().default('信息收集'),
  core_need: z.string().default('需要结合材料进一步判断'),
  missing_information: z.array(z.string()).default([]),
  risk_flags: z.array(z.string()).default([]),
  reply_goal: z.string().default('完成本轮沟通目标'),
  manual_review_required: z.boolean().default(false),
  manual_review_reason: z.string().default(''),
  product_fit: z.string().default(''),
  quote_status: z.string().default(''),
  service_scope: z.string().default(''),
  key_limits: z.array(z.string()).default([]),
})

export const resultSchema = z.object({
  task_mode: z.enum(taskModes),
  internal_analysis: analysisSchema,
  recommended_reply: z.string(),
  facts_used: z.array(z.string()).default([]),
  uncertain_items: z.array(z.string()).default([]),
})

export function normalizeResult(input, mode) {
  const parsed = resultSchema.safeParse({ ...input, task_mode: mode })
  if (!parsed.success) throw new Error('模型返回的结构化内容不完整')
  return parsed.data
}
