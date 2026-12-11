import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { sqliteD1 } from './sqlite-d1.mjs'
import { Cipher } from '../shared/crm/crypto.mjs'
import { deliveryRequest } from '../shared/assessment/delivery.mjs'
import { AssessmentError, handleStudentAssessmentRequest, resolveAssessment } from '../shared/assessment/store.mjs'
import { isLocalBrowserOrigin, validAgentSession, resolveAssessment as resolveLegacy } from './assessment-proxy.mjs'
import { loadKnowledge } from './knowledge.mjs'

let local
function localStorage() {
  if (local) return local
  const dir = process.env.DEPIN_LOCAL_DELIVERY_DIR || path.resolve('_local_inputs/delivery')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const keyFile = path.join(dir, 'keys.json')
  if (!fs.existsSync(keyFile)) {
    fs.writeFileSync(keyFile, JSON.stringify({ key: crypto.randomBytes(32).toString('base64'), secret: crypto.randomBytes(32).toString('hex') }), { mode: 0o600, flag: 'wx' })
  }
  const {key, secret} = JSON.parse(fs.readFileSync(keyFile, 'utf8'))
  const schema = ['003_assessment','006_assessment_delivery'].map(name => fs.readFileSync(new URL('../database/' + name + '.sql', import.meta.url), 'utf8')).join('\n')
  local = { db: sqliteD1(path.join(dir, 'delivery.sqlite'), schema), cipher: new Cipher({local: key}, 'local'), secret }
  return local
}

export async function handleDelivery(req, res, provider) {
  if (!['/api/delivery','/api/assessment/submit'].includes(req.url)) return false
  const origin = req.headers.origin
  function send(status, data) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(data))
    return true
  }
  if (!isLocalBrowserOrigin(origin) || req.method !== 'POST') return send(403, { error: 'origin_not_allowed' })
  if (req.url === '/api/delivery' && !validAgentSession(req, process.env.PREVIEW_ACCESS_CODE)) return send(401, {error: 'agent_session_required'})
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 800000) return send(413, {error: 'request_too_large'})
      chunks.push(chunk)
    }
    const data = Buffer.concat(chunks).toString('utf8')
    const {db, cipher, secret} = localStorage()
    const remoteAddress = req.socket.remoteAddress
    if (req.url === '/api/assessment/submit') {
      const request = new Request(origin + req.url, { method:'POST', headers:req.headers, body:data })
      const result = await handleStudentAssessmentRequest(request, { db, cipher, accessCodeSecret:secret, remoteAddress, allowedOrigin:origin })
      return send(result.status, await result.json())
    }
    const result = await deliveryRequest(JSON.parse(data), {
      db, cipher, secret,
      resolve: async code => {
        try {
          return await resolveAssessment(db, cipher, secret, code, { corp_id:'local',user_id:'teacher' })
        } catch (error) {
          if (error.code !== 'assessment_not_found' || !process.env.ASSESSMENT_API_ORIGIN) throw error
          const response = await resolveLegacy({accessCode:code, agentSessionValid:true, requestMarker:'DEPIN-AGENT', origin, remoteAddress})
          if (response.status !== 200) throw new AssessmentError(response.body?.error, response.status)
          return response.body
        }
      },
      generate: async (form, action, script) => provider.generate({
        mode: 'career_script', form, action, knowledge: await loadKnowledge('career_script', form),
        snapshot: { recommended_reply: script, internal_analysis: {} },
      }),
    })
    return send(200,result)
  } catch (error) {
    return send(error.status || 503, {error: error.errorType || error.code || 'assessment_service_unavailable'})
  }
}
