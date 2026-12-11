import crypto from 'node:crypto'
import { buildCareerReport } from '../shared/career-knowledge/report.mjs'

const ROUTE = '/api/assessment/resolve'
const AGENT_ACCESS_ROUTE = '/api/preview'
const SESSION_SECONDS = 60 * 60
const LOGIN_WINDOW_MS = 10 * 60 * 1000
const LOGIN_MAX_FAILURES = 5
const loginFailures = new Map()
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const SCORE_DIMENSIONS = {
  RIASEC: ['R', 'I', 'A', 'S', 'E', 'C'],
  BIG5: ['E', 'A', 'C', 'N', 'O'],
  VALUES: ['TF', 'GM', 'AU', 'SE', 'EC', 'SV', 'CH', 'LS'],
}

function normalizeAccessCode(value) {
  if (typeof value !== 'string' || value.length > 128) return null
  const canonical = value.trim().replace(/[\s-]/g, '').toUpperCase()
  if (canonical.length !== 22 || !canonical.startsWith('DP')) return null
  if ([...canonical.slice(2)].some(character => !CODE_ALPHABET.includes(character))) return null
  return `DP-${canonical.slice(2).match(/.{4}/g).join('-')}`
}

function isLoopbackAddress(address = '') {
  return address === '::1' || address === '0:0:0:0:0:0:0:1' ||
    address.startsWith('127.') || address.startsWith('::ffff:127.')
}

export function isLocalBrowserOrigin(value = '', env = process.env) {
  try {
    const origin = new URL(value)
    return origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname) &&
      origin.port === String(env.LOCAL_AGENT_WEB_PORT || 5173) && origin.pathname === '/' && !origin.username && !origin.password &&
      !origin.search && !origin.hash
  } catch {
    return false
  }
}

function backendOrigin(value = '') {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.pathname !== '/' || url.username || url.password || url.search || url.hash) return null
    return url.origin
  } catch {
    return null
  }
}

function validScores(result) {
  if (!result || typeof result !== 'object' || typeof result.version !== 'string') return false
  const scores = result.scores
  if (!scores || typeof scores !== 'object' || Array.isArray(scores)) return false
  for (const [section, dimensions] of Object.entries(SCORE_DIMENSIONS)) {
    const sectionScores = scores[section]
    if (!sectionScores || typeof sectionScores !== 'object' || Array.isArray(sectionScores)) return false
    const keys = Object.keys(sectionScores)
    if (keys.length !== dimensions.length || dimensions.some(key => !keys.includes(key))) return false
    if (dimensions.some(key => typeof sectionScores[key] !== 'number' || !Number.isFinite(sectionScores[key]) || sectionScores[key] < 0 || sectionScores[key] > 100)) return false
  }
  if (Object.keys(scores).length !== Object.keys(SCORE_DIMENSIONS).length) return false
  return typeof result.r_code === 'string' && Array.isArray(result.top_values)
}

function projectRecord(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const rawProfile = payload.profile
  if (!rawProfile || typeof rawProfile !== 'object' || Array.isArray(rawProfile)) return null
  for (const key of ['name', 'school', 'major', 'grade']) {
    if (typeof rawProfile[key] !== 'string' || !rawProfile[key].trim()) return null
  }
  const answers = payload.answers
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null
  const expectedIds = [
    ...Array.from({ length: 30 }, (_, index) => `R${String(index + 1).padStart(3, '0')}`),
    ...Array.from({ length: 50 }, (_, index) => `B${String(index + 1).padStart(3, '0')}`),
    ...Array.from({ length: 24 }, (_, index) => `V${String(index + 1).padStart(3, '0')}`),
  ]
  const answerIds = Object.keys(answers)
  if (answerIds.length !== 104 || expectedIds.some(id => !Object.hasOwn(answers, id))) return null
  if (expectedIds.some(id => !Number.isInteger(answers[id]) || answers[id] < 1 || answers[id] > 5)) return null
  if (!validScores(payload.result) || typeof payload.instrument_version !== 'string' ||
      typeof payload.consent_version !== 'string' || !Number.isFinite(payload.submitted_at)) return null

  const profile = Object.fromEntries(['name', 'school', 'major', 'grade', 'city', 'direction', 'experience', 'question']
    .filter(key => typeof rawProfile[key] === 'string')
    .map(key => [key, rawProfile[key]]))
  const result = {
    version: payload.result.version,
    scores: payload.result.scores,
    r_code: payload.result.r_code,
    top_values: payload.result.top_values,
  }
  return {
    profile,
    instrument_version: payload.instrument_version,
    consent_version: payload.consent_version,
    consent_at: Number.isFinite(payload.consent_at) ? payload.consent_at : null,
    submitted_at: payload.submitted_at,
    answers,
    result,
    integrity: {
      answers_complete: true,
      score_dimensions: 19,
      version_matches: payload.instrument_version === payload.result.version,
    },
    career_report: buildCareerReport({ profile, result }),
  }
}

function response(status, error) {
  return { status, body: error ? { error } : undefined }
}

function cookieValue(req, name) {
  return String(req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))?.slice(name.length + 1) || ''
}

export function validAgentSession(req, secret, now = Date.now()) {
  if (!secret) return false
  const value = cookieValue(req, 'preview_session')
  const [encoded, signature] = value.split('.')
  if (!encoded || !signature) return false
  try {
    const payload = Buffer.from(encoded, 'base64url').toString('utf8')
    const [stamp, nonce, extra] = payload.split('.')
    const age = Math.floor(now / 1000) - Number(stamp)
    if (!stamp || !nonce || extra || !Number.isFinite(age) || age < 0 || age > SESSION_SECONDS) return false
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url')
    const left = Buffer.from(expected)
    const right = Buffer.from(signature)
    return left.length === right.length && crypto.timingSafeEqual(left, right)
  } catch {
    return false
  }
}

function accessCodeEquals(candidate, expected) {
  const left = Buffer.from(candidate)
  const right = Buffer.from(expected)
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

async function readSmallBody(req, limit = 8_192) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (Buffer.byteLength(body) > limit) throw new Error('body_too_large')
  }
  return JSON.parse(body)
}

function localJson(res, status, body, origin = '', env = process.env, extraHeaders = {}) {
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    vary: 'Origin',
    ...extraHeaders,
  }
  if (isLocalBrowserOrigin(origin, env)) headers['access-control-allow-origin'] = origin
  res.writeHead(status, headers)
  res.end(JSON.stringify(body))
}

export async function handleAgentPreview(req, res, options = {}) {
  if (req.url?.split('?')[0] !== AGENT_ACCESS_ROUTE) return false
  const env = options.env || process.env
  const origin = req.headers.origin || (req.method === 'GET' ? 'http://' + req.headers.host : '')
  const send = (status, body, extra = {}) => localJson(res, status, body, origin, env, extra)
  if (!isLocalBrowserOrigin(origin, env)) {
    send(403, { error: 'local_access_required' })
    return true
  }
  if (req.method === 'GET') {
    if (!env.PREVIEW_ACCESS_CODE) send(503, { error: 'agent_access_code_not_configured' })
    else send(200, { authenticated: validAgentSession(req, env.PREVIEW_ACCESS_CODE) })
    return true
  }
  if (req.method !== 'POST') {
    send(405, { error: 'method_not_allowed' }, { allow: 'GET, POST, OPTIONS' })
    return true
  }
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    send(415, { error: 'invalid_request' })
    return true
  }
  if (!env.PREVIEW_ACCESS_CODE) {
    send(503, { error: 'agent_access_code_not_configured' })
    return true
  }
  let body
  try { body = await readSmallBody(req) } catch {
    send(400, { error: 'invalid_request' })
    return true
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'access_code') || typeof body.access_code !== 'string') {
    send(400, { error: 'invalid_request' })
    return true
  }
  const address = req.socket?.remoteAddress || 'unknown'
  const now = Date.now()
  const current = loginFailures.get(address)
  if (current && current.resetAt > now && current.count >= LOGIN_MAX_FAILURES) {
    send(429, { error: 'agent_access_rate_limited' })
    return true
  }
  if (!accessCodeEquals(body.access_code, env.PREVIEW_ACCESS_CODE)) {
    loginFailures.set(address, current && current.resetAt > now ? { count: current.count + 1, resetAt: current.resetAt } : { count: 1, resetAt: now + LOGIN_WINDOW_MS })
    send(401, { error: 'agent_access_code_invalid', code_required: true })
    return true
  }
  loginFailures.delete(address)
  const stamp = Math.floor(now / 1000).toString()
  const payload = `${stamp}.${crypto.randomUUID()}`
  const value = `${Buffer.from(payload).toString('base64url')}.${crypto.createHmac('sha256', env.PREVIEW_ACCESS_CODE).update(payload).digest('base64url')}`
  const secure = req.socket?.encrypted ? '; Secure' : ''
  send(200, { ok: true }, { 'set-cookie': `preview_session=${value}; Max-Age=${SESSION_SECONDS}; Path=/; HttpOnly; SameSite=Strict${secure}` })
  return true
}

export async function resolveAssessment({
  accessCode,
  origin,
  remoteAddress,
  requestMarker,
  agentSessionValid = false,
  env = process.env,
  fetchImpl = globalThis.fetch,
}) {
  if (!agentSessionValid) return response(401, 'agent_session_required')
  if (!isLoopbackAddress(remoteAddress) || !isLocalBrowserOrigin(origin, env) || requestMarker !== 'DEPIN-AGENT') {
    return response(403, 'local_access_required')
  }

  const code = normalizeAccessCode(accessCode)
  if (!code) return response(400, 'invalid_access_code')

  const apiOrigin = backendOrigin(env.ASSESSMENT_API_ORIGIN || '')
  const internalApiKey = typeof env.ASSESSMENT_INTERNAL_API_KEY === 'string' ? env.ASSESSMENT_INTERNAL_API_KEY.trim() : ''
  if (!apiOrigin || !internalApiKey) return response(503, 'assessment_proxy_not_configured')

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8_000)
  try {
    const upstream = await fetchImpl(`${apiOrigin}/api/internal/assessment/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Internal-API-Key': internalApiKey },
      body: JSON.stringify({ access_code: code }),
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
    if (upstream.status === 404) return response(404, 'assessment_not_found')
    if (upstream.status === 401 || upstream.status === 503) return response(503, 'assessment_service_unavailable')
    if (upstream.status === 429) return response(429, 'assessment_rate_limited')
    if (upstream.status === 400 || upstream.status === 422) return response(400, 'invalid_access_code')
    if (!upstream.ok) return response(502, 'assessment_service_unavailable')
    let payload
    try { payload = await upstream.json() } catch { return response(502, 'assessment_invalid_response') }
    const record = projectRecord(payload)
    return record ? { status: 200, body: record } : response(502, 'assessment_invalid_response')
  } catch {
    return response(502, 'assessment_service_unavailable')
  } finally {
    clearTimeout(timeout)
  }
}

function readBody(req, limit = 512) {
  return new Promise((resolve, reject) => {
    let body = ''
    let settled = false
    req.on('data', chunk => {
      if (settled) return
      body += chunk
      if (body.length > limit) {
        settled = true
        reject(new Error('body_too_large'))
      }
    })
    req.on('end', () => {
      if (!settled) {
        settled = true
        resolve(body)
      }
    })
    req.on('error', error => {
      if (!settled) {
        settled = true
        reject(error)
      }
    })
  })
}

export async function handleAssessmentProxy(req, res, options = {}) {
  if (req.url?.split('?')[0] !== ROUTE) return false
  const env = options.env || process.env
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST', 'cache-control': 'no-store' })
    res.end()
    return true
  }
  const origin = req.headers.origin || (req.method === 'GET' ? 'http://' + req.headers.host : '')
  const send = (status, body) => {
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, private',
      'x-content-type-options': 'nosniff',
      vary: 'Origin',
    }
    if (isLocalBrowserOrigin(origin, env)) headers['access-control-allow-origin'] = origin
    res.writeHead(status, headers)
    res.end(JSON.stringify(body || {}))
  }
  if (!isLocalBrowserOrigin(origin, env) || req.headers['x-requested-with'] !== 'DEPIN-AGENT') {
    send(403, { error: 'local_access_required' })
    return true
  }
  if (!env.PREVIEW_ACCESS_CODE) {
    send(503, { error: 'agent_access_code_not_configured' })
    return true
  }
  if (!validAgentSession(req, env.PREVIEW_ACCESS_CODE)) {
    send(401, { error: 'agent_session_required', code_required: true })
    return true
  }
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    send(415, { error: 'invalid_request' })
    return true
  }
  let body
  try {
    const raw = await readBody(req)
    body = JSON.parse(raw)
  } catch {
    send(400, { error: 'invalid_request' })
    return true
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'access_code')) {
    send(400, { error: 'invalid_request' })
    return true
  }
  const result = await resolveAssessment({
    accessCode: body.access_code,
    origin,
    remoteAddress: req.socket?.remoteAddress || '',
    requestMarker: req.headers['x-requested-with'],
    agentSessionValid: true,
    ...options,
  })
  send(result.status, result.body || { error: result.status === 200 ? 'assessment_invalid_response' : 'assessment_resolve_failed' })
  return true
}
