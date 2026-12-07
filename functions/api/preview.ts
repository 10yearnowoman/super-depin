import type { PagesFunction } from '../types'
import { establishPreview, hasAgentSession } from '../_lib/access'
import { json, options, originError, readJson, safeError, sameOrigin, textField } from '../_lib/http'

export const onRequest: PagesFunction = async (context) => {
  if (context.request.method === 'OPTIONS') return options(context)
  if (!sameOrigin(context.request, context.env)) return originError(context)

  if (context.request.method === 'GET') {
    if (!context.env.PREVIEW_ACCESS_CODE) return json(context.request, context.env, 503, { error: 'agent_access_code_not_configured' })
    return json(context.request, context.env, 200, { authenticated: await hasAgentSession(context.request, context.env) })
  }
  if (context.request.method !== 'POST') return json(context.request, context.env, 405, { error: '请求方法不支持。' }, { allow: 'GET, POST, OPTIONS' })

  try {
    const body = await readJson(context.request, 8_192)
    const accessCode = textField(body.access_code ?? body.accessCode, 256, '得聘Agent访问码', true)
    return establishPreview(context, accessCode)
  } catch (error) {
    return json(context.request, context.env, 400, { error: safeError(error, '访问码请求格式不正确，请重试。') })
  }
}
