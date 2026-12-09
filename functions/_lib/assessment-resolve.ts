import { Cipher } from '../../shared/crm/crypto.mjs'
import { AssessmentError, resolveAssessment } from '../../shared/assessment/store.mjs'
import type { Env, PagesContext } from '../types'
import { rateLimit, requireAgentSession } from './access'
import { allowedOrigin, json, options, readJson, textField } from './http'

function originMatches(context: PagesContext): boolean {
  const origin = context.request.headers.get('Origin')
  return Boolean(origin && origin === allowedOrigin(context.request, context.env))
}

export async function resolveAssessmentForAgent(request: Request, env: Env): Promise<Response> {
  const context: PagesContext = { request, env, params: {}, next: async () => new Response(null), waitUntil: () => undefined }
  if (request.method === 'OPTIONS') {
    if (!originMatches(context)) return json(request, env, 403, { error: 'origin_not_allowed' })
    return options(context)
  }
  if (request.method !== 'POST') return json(request, env, 405, { error: 'method_not_allowed' }, { allow: 'POST, OPTIONS' })
  if (!originMatches(context)) return json(request, env, 403, { error: 'origin_not_allowed' })
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return json(request, env, 415, { error: 'invalid_request' })

  const authError = await requireAgentSession(context)
  if (authError) return authError
  const limited = rateLimit(context, 20)
  if (limited) return limited

  if (!env.CRM_DB || !env.CUSTOMER_DATA_KEYS || !env.CUSTOMER_ACTIVE_KEY_ID || !env.ASSESSMENT_ACCESS_CODE_SECRET) {
    return json(request, env, 503, { error: 'assessment_service_unavailable' })
  }

  try {
    const body = await readJson(request, 8_192)
    if (Object.keys(body).some(key => key !== 'access_code')) return json(request, env, 400, { error: 'invalid_request' })
    const accessCode = textField(body.access_code, 128, '访问码', true)
    const cipher = new Cipher(JSON.parse(env.CUSTOMER_DATA_KEYS), env.CUSTOMER_ACTIVE_KEY_ID)
    const record = await resolveAssessment(env.CRM_DB, cipher, env.ASSESSMENT_ACCESS_CODE_SECRET, accessCode, {
      corp_id: 'agent-workbench',
      user_id: 'agent-access-code-session',
    })
    return json(request, env, 200, record as Record<string, unknown>, { 'referrer-policy': 'no-referrer' })
  } catch (error) {
    if (error instanceof AssessmentError) return json(request, env, error.status, { error: error.code })
    const message = error instanceof Error ? error.message : String(error)
    if (/no such table:\s*assessment_(?:submissions|access_audit|submit_limits|resolve_limits)\b/i.test(message)) {
      return json(request, env, 503, { error: 'assessment_schema_missing', migration: 'database/003_assessment.sql' })
    }
    return json(request, env, 503, { error: 'assessment_service_unavailable' })
  }
}
