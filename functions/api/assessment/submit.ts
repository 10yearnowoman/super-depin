import type { PagesFunction } from '../../types'
import { Cipher } from '../../../shared/crm/crypto.mjs'
import { handleStudentAssessmentRequest } from '../../../shared/assessment/store.mjs'

export const onRequest: PagesFunction = async ({ request, env }) => {
  if (!env.CRM_DB || !env.CUSTOMER_DATA_KEYS || !env.CUSTOMER_ACTIVE_KEY_ID || !env.ASSESSMENT_ACCESS_CODE_SECRET) {
    return new Response(JSON.stringify({ error: 'assessment_service_unavailable' }), {
      status: 503,
      headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  try {
    const cipher = new Cipher(JSON.parse(env.CUSTOMER_DATA_KEYS), env.CUSTOMER_ACTIVE_KEY_ID)
    return await handleStudentAssessmentRequest(request, {
      db: env.CRM_DB,
      cipher,
      accessCodeSecret: env.ASSESSMENT_ACCESS_CODE_SECRET,
      allowedOrigin: new URL(request.url).origin,
      remoteAddress: request.headers.get('CF-Connecting-IP') || '',
    })
  } catch {
    return new Response(JSON.stringify({ error: 'assessment_service_unavailable' }), {
      status: 503,
      headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' },
    })
  }
}
