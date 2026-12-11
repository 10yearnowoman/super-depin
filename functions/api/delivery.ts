import type { PagesFunction } from '../types'
import { requireAgentSession, rateLimit } from '../_lib/access'
import { allowedOrigin, json, readJson, safeError } from '../_lib/http'
import { generateAgent, ProviderError } from '../_lib/agent-engine'
import { knowledgeFor } from '../_lib/runtime'
import { Cipher } from '../../shared/crm/crypto.mjs'
import { AssessmentError, resolveAssessment } from '../../shared/assessment/store.mjs'
import { deliveryRequest } from '../../shared/assessment/delivery.mjs'

export const onRequest: PagesFunction = async context => {
  const { request, env } = context
  const fail = (status: number, error: string) => json(request, env, status, { error })
  if (request.method !== 'POST') return fail(405, 'method_not_allowed')
  if (request.headers.get('Origin') !== allowedOrigin(request, env)) return fail(403, 'origin_not_allowed')
  const denied = await requireAgentSession(context) || rateLimit(context, 90)
  if (denied) return denied
  const { CRM_DB: db, CUSTOMER_DATA_KEYS: keys, CUSTOMER_ACTIVE_KEY_ID: active, ASSESSMENT_ACCESS_CODE_SECRET: secret } = env
  if (!db || !keys || !active || !secret) return fail(503, 'assessment_service_unavailable')
  try {
    const body = await readJson(request, 800_000)
    const cipher = new Cipher(JSON.parse(keys), active)
    const result = await deliveryRequest(body, {
      db, cipher, secret,
      resolve: code => resolveAssessment(db, cipher, secret, code, { corp_id: 'agent-workbench', user_id: 'agent-access-code-session' }),
      generate: async (form, action, script) => {
        const snapshot = { recommended_reply: script, internal_analysis: {} }
        const knowledge = await knowledgeFor('career_script', form)
        const generated = await generateAgent('career_script', form, action, snapshot, env, knowledge.text)
        return generated.result
      },
    })
    return json(request, env, 200, result)
  } catch (error) {
    if (error instanceof ProviderError) return fail(503, error.errorType)
    if (error instanceof AssessmentError) return fail(error.status, error.code)
    if (/no such table: assessment_delivery/.test(String(error))) return fail(503, 'delivery_schema_missing')
    return fail(503, safeError(error, 'assessment_service_unavailable'))
  }
}
