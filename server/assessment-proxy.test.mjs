import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleAgentPreview, handleAssessmentProxy, resolveAssessment } from './assessment-proxy.mjs'

const origin = 'http://127.0.0.1:8765'
const baseRequest = {
  accessCode: `DP${'A'.repeat(20)}`,
  origin: 'http://localhost:5173',
  remoteAddress: '127.0.0.1',
  requestMarker: 'DEPIN-AGENT',
  agentSessionValid: true,
}
const env = { ASSESSMENT_API_ORIGIN: origin, ASSESSMENT_INTERNAL_API_KEY: 'server-only-test-key' }

function assessmentRecord() {
  const answers = Object.fromEntries([
    ...Array.from({ length: 30 }, (_, index) => `R${String(index + 1).padStart(3, '0')}`),
    ...Array.from({ length: 50 }, (_, index) => `B${String(index + 1).padStart(3, '0')}`),
    ...Array.from({ length: 24 }, (_, index) => `V${String(index + 1).padStart(3, '0')}`),
  ].map((id, index) => [id, index % 5 + 1]))
  const scores = {
    RIASEC: Object.fromEntries(['R', 'I', 'A', 'S', 'E', 'C'].map(key => [key, 50])),
    BIG5: Object.fromEntries(['E', 'A', 'C', 'N', 'O'].map(key => [key, 50])),
    VALUES: Object.fromEntries(['TF', 'GM', 'AU', 'SE', 'EC', 'SV', 'CH', 'LS'].map(key => [key, 50])),
  }
  return {
    submission_id: 'internal-submission-id',
    student_id: 'internal-student-id',
    profile: { name: '合成测试学生', school: '示例大学', major: '测试专业', grade: '大二', direction: '测试方向', unexpected: 'must-not-pass' },
    instrument_version: 'depin-standard-104-v1.0',
    consent_version: 'depin-assessment-privacy-v1',
    consent_at: 1_800_000_000,
    submitted_at: 1_800_000_100,
    answers,
    result: { version: 'depin-standard-104-v1.0', scores, r_code: 'RIA', top_values: ['TF', 'GM', 'AU'], internal: 'must-not-pass' },
  }
}

afterEach(() => vi.restoreAllMocks())

function localRequest(method, url, body = '', headers = {}, remoteAddress = '127.0.0.1') {
  return {
    method,
    url,
    headers: { origin: 'http://127.0.0.1:5173', ...headers },
    socket: { remoteAddress },
    async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(body) },
  }
}

function localResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(status, headers) { this.statusCode = status; this.headers = headers },
    end(body = '') { this.body = body },
  }
}

describe('local assessment resolver proxy', () => {
  it('establishes the existing Agent session with an HttpOnly strict cookie', async () => {
    const authEnv = { PREVIEW_ACCESS_CODE: 'agent-code-test', LOCAL_AGENT_WEB_PORT: '5173' }
    const loginResponse = localResponse()
    await handleAgentPreview(localRequest('POST', '/api/preview', JSON.stringify({ access_code: 'agent-code-test' }), { 'content-type': 'application/json' }), loginResponse, { env: authEnv })
    expect(loginResponse.statusCode).toBe(200)
    expect(loginResponse.headers['set-cookie']).toContain('HttpOnly')
    expect(loginResponse.headers['set-cookie']).toContain('SameSite=Strict')
    expect(loginResponse.body).not.toContain('agent-code-test')

    const sessionCookie = loginResponse.headers['set-cookie'].split(';', 1)[0]
    const statusResponse = localResponse()
    await handleAgentPreview(localRequest('GET', '/api/preview', '', { cookie: sessionCookie }), statusResponse, { env: authEnv })
    expect(statusResponse.statusCode).toBe(200)
    expect(JSON.parse(statusResponse.body)).toEqual({ authenticated: true })
  })

  it('blocks local student lookup without the signed Agent session cookie', async () => {
    const proxyEnv = { ...env, PREVIEW_ACCESS_CODE: 'agent-code-test', LOCAL_AGENT_WEB_PORT: '5173' }
    const response = localResponse()
    const fetchImpl = vi.fn()
    await handleAssessmentProxy(localRequest('POST', '/api/assessment/resolve', JSON.stringify({ access_code: baseRequest.accessCode }), {
      'content-type': 'application/json', 'x-requested-with': 'DEPIN-AGENT',
    }), response, { env: proxyEnv, fetchImpl })
    expect(response.statusCode).toBe(401)
    expect(JSON.parse(response.body)).toMatchObject({ error: 'agent_session_required', code_required: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('forwards the normalized code and server-only key, returning only the validated assessment record', async () => {
    const record = assessmentRecord()
    let request
    const fetchImpl = vi.fn(async (url, options) => {
      request = { url, options }
      return new Response(JSON.stringify(record), { status: 200, headers: { 'content-type': 'application/json' } })
    })

    const result = await resolveAssessment({ ...baseRequest, env, fetchImpl })

    expect(result.status).toBe(200)
    expect(request.url).toBe(`${origin}/api/internal/assessment/resolve`)
    expect(request.options.headers['X-Internal-API-Key']).toBe(env.ASSESSMENT_INTERNAL_API_KEY)
    expect(JSON.parse(request.options.body)).toEqual({ access_code: `DP-${'AAAA-'.repeat(4)}AAAA` })
    expect(request.options.cache).toBe('no-store')
    expect(result.body.answers).toEqual(record.answers)
    expect(Object.keys(result.body.answers)).toHaveLength(104)
    expect(Object.values(result.body.result.scores).reduce((count, dimensions) => count + Object.keys(dimensions).length, 0)).toBe(19)
    expect(result.body.profile).not.toHaveProperty('unexpected')
    expect(result.body).not.toHaveProperty('submission_id')
    expect(result.body).not.toHaveProperty('student_id')
    expect(JSON.stringify(result.body)).not.toContain(env.ASSESSMENT_INTERNAL_API_KEY)
    expect(JSON.stringify(result.body)).not.toContain('internal-submission-id')
  })

  it('rejects non-loopback callers and browsers before any backend request', async () => {
    const fetchImpl = vi.fn()
    const remote = await resolveAssessment({ ...baseRequest, remoteAddress: '192.0.2.10', env, fetchImpl })
    const foreignOrigin = await resolveAssessment({ ...baseRequest, origin: 'https://example.invalid', env, fetchImpl })
    const missingMarker = await resolveAssessment({ ...baseRequest, requestMarker: '', env, fetchImpl })
    expect(remote.status).toBe(403)
    expect(foreignOrigin.status).toBe(403)
    expect(missingMarker.status).toBe(403)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('requires an authenticated Agent session before resolving a student code', async () => {
    const fetchImpl = vi.fn()
    const result = await resolveAssessment({ ...baseRequest, agentSessionValid: false, env, fetchImpl })
    expect(result).toMatchObject({ status: 401, body: { error: 'agent_session_required' } })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('fails closed for missing keys and non-loopback upstream addresses', async () => {
    const fetchImpl = vi.fn()
    const missingKey = await resolveAssessment({ ...baseRequest, env: { ASSESSMENT_API_ORIGIN: origin }, fetchImpl })
    const remoteBackend = await resolveAssessment({ ...baseRequest, env: { ASSESSMENT_API_ORIGIN: 'https://assessment.example.invalid', ASSESSMENT_INTERNAL_API_KEY: 'secret' }, fetchImpl })
    expect(missingKey).toMatchObject({ status: 503, body: { error: 'assessment_proxy_not_configured' } })
    expect(remoteBackend).toMatchObject({ status: 503, body: { error: 'assessment_proxy_not_configured' } })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('validates malformed codes without forwarding them', async () => {
    const fetchImpl = vi.fn()
    const result = await resolveAssessment({ ...baseRequest, accessCode: 'not-a-code', env, fetchImpl })
    expect(result).toMatchObject({ status: 400, body: { error: 'invalid_access_code' } })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('maps missing records, authorization failures, rate limits and outages to safe errors', async () => {
    for (const [status, expected] of [[404, 404], [401, 503], [429, 429], [500, 502]]) {
      const fetchImpl = vi.fn(async () => new Response('{}', { status }))
      const result = await resolveAssessment({ ...baseRequest, env, fetchImpl })
      expect(result.status).toBe(expected)
      expect(JSON.stringify(result)).not.toContain(baseRequest.accessCode)
    }
    const disconnected = await resolveAssessment({ ...baseRequest, env, fetchImpl: vi.fn(async () => { throw new Error('network unavailable') }) })
    expect(disconnected).toMatchObject({ status: 502, body: { error: 'assessment_service_unavailable' } })
  })

  it('rejects incomplete answer or score payloads instead of showing partial student data', async () => {
    const record = assessmentRecord()
    delete record.answers.R001
    const incomplete = await resolveAssessment({ ...baseRequest, env, fetchImpl: vi.fn(async () => new Response(JSON.stringify(record), { status: 200 })) })
    expect(incomplete).toMatchObject({ status: 502, body: { error: 'assessment_invalid_response' } })
  })
})
