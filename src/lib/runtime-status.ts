export type RuntimeHealth = { ok: boolean; deepseek_configured?: boolean; model?: string; model_connection_status?: string; private_jobs_loaded?: number; industry_templates_loaded?: number; industry_templates_status?: string; catalog_status?: string; build_commit?: string | null; build_source?: string }

export function agentAccessMessage(payload: { error?: unknown; code_accepted?: unknown }): string {
  const code = typeof payload.error === 'string' ? payload.error : ''
  if (code === 'agent_access_rate_limit_schema_missing') return '登录限流表尚未建立（database/004_agent_access_attempts.sql）。访问码尚未被判定为错误，请先完成迁移后再试。'
  if (code === 'agent_access_rate_limit_unavailable' && payload.code_accepted === true) return '访问码已核对，但限流状态没能写回，会话未发放。请稍后重试，不要更换访问码。'
  if (code === 'agent_access_rate_limit_unavailable') return '访问限流暂时不可用，访问码尚未被判定为错误。请稍后重试。'
  if (code === 'agent_access_code_not_configured') return '得聘Agent访问码尚未配置，请联系管理员。'
  if (code) return code
  return '访问码验证失败，请重试。'
}

export function catalogStatusLabel(status: string | undefined, loaded: number | undefined): string {
  if (status === 'unbound') return '未绑定（不是零条匹配）'
  if (status === 'schema_missing') return '已绑定但缺表'
  if (status === 'unavailable') return '读取失败'
  if (status === 'ready') return `已连接 ${loaded ?? 0} 条`
  return loaded === undefined ? '待检查' : String(loaded)
}
export function runtimeLabel(health: RuntimeHealth | null): string {
  if (!health?.ok) return '正在检查运行环境或后端不可用'
  if (!health.deepseek_configured) return 'DeepSeek 未配置｜学生回复为规则草稿，职业规划为 Demo'
  if (health.model_connection_status === 'success') return 'DeepSeek 真实调用已成功｜学生回复仍由规则 Writer 生成'
  if (health.model_connection_status === 'failed') return 'DeepSeek 调用失败｜不能视为真实模型验收通过'
  return 'DeepSeek 已配置，真实连接尚未验证'
}
export function resultLabel(result: {execution_mode?:string;demo_mode:boolean}): string {
  if (result.demo_mode || result.execution_mode === 'demo') return '本次：Demo 模拟输出，未调用真实模型'
  if (result.execution_mode === 'rules_with_model_explanation') return '本次：规则 Writer 草稿＋真实模型内部解释；推荐发送不是模型生成'
  if (result.execution_mode === 'rules') return '本次：规则状态机与模板草稿，未调用模型'
  if (result.execution_mode === 'real_model') return '本次：真实模型生成，仍须人工审阅'
  return '本次输出来源未确认，请勿作为真实模型验收结果'
}

export function satisfiedConditions(brain: {verified_facts:Record<string,{value:string|boolean}>;missing_information:string[];customer_role:string}): string[] {
  const labels:Record<string,string> = {targetRole:'目标岗位',experience:'口述经历或简历证据',major:'专业',grade:'年级',city:'地点',mode:'实习形式',duration:'可参与周期',availableFrom:'可到岗时间',applicationIntent:'申请意愿',serviceNatureKnown:'已理解付费项目与公开招聘的区别',studentParticipation:'学生本人参与意愿',goalsAligned:'家长与学生目标一致性'}
  return Object.entries(labels).filter(([key,label]) => {
    if (brain.customer_role !== '家长' && ['studentParticipation','goalsAligned'].includes(key)) return false
    const value = brain.verified_facts[key]?.value
    return value !== undefined && value !== false && String(value).trim() !== '' && !brain.missing_information.includes(label)
  }).map(([,label])=>label)
}
