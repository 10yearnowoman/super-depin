import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { sqliteD1 } from '../../server/sqlite-d1.mjs'
import { Cipher } from '../crm/crypto.mjs'
import { handleStudentAssessmentRequest } from './store.mjs'
import questionBank from '../../assessment/student-source/questions.server.json' with { type: 'json' }
import { onRequest as preview } from '../../functions/api/preview'
import { onRequest as resolveRoute } from '../../functions/api/customer/assessment/resolve'

const origin = 'https://pages.test'
const accessCodeSecret = 'synthetic-assessment-access-secret'
const agentCode = 'synthetic-agent-access-code'
const encryptionKey = Buffer.from(new Uint8Array(32).fill(9)).toString('base64')
const dataKeys = JSON.stringify({ test: encryptionKey })
const answers = Object.fromEntries(questionBank.questions.map((question, index) => [question.id, (index % 5) + 1]))
const profile = { name: '虚构验收学生', school: '示例大学', major: '测试专业', grade: '大三', city: '示例城市', direction: '产品研究', experience: '', question: '如何选择方向' }
const env = { PREVIEW_ACCESS_CODE: agentCode, CRM_DB: undefined, CUSTOMER_DATA_KEYS: dataKeys, CUSTOMER_ACTIVE_KEY_ID: 'test', ASSESSMENT_ACCESS_CODE_SECRET: accessCodeSecret }

function context(request, contextEnv = env) {
  return { request, env: contextEnv, params: {}, next: async () => new Response(null), waitUntil: () => undefined }
}

function requestFor(url, body, headers = {}) {
  return new Request(`${origin}${url}`, {
    method: 'POST',
    headers: { origin, host: 'pages.test', 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

let db

beforeEach(() => {
  const crm = fs.readFileSync(new URL('../../database/002_customer_context.sql', import.meta.url), 'utf8')
  const assessment = fs.readFileSync(new URL('../../database/003_assessment.sql', import.meta.url), 'utf8')
  const loginThrottle = fs.readFileSync(new URL('../../database/004_agent_access_attempts.sql', import.meta.url), 'utf8')
  db = sqliteD1(':memory:', `${crm}\n${assessment}\n${loginThrottle}`)
  env.CRM_DB = db
})

afterEach(() => db?.close())

describe('protected Cloudflare assessment resolution', () => {
  it('reuses the Agent session and returns the exact saved 104 answers and 19 scores without WeCom config', async () => {
    const submission = requestFor('/api/assessment/submit', {
      submission_key: '178f748e-6a0a-47d1-8846-8fd93db7b834',
      instrument_version: 'depin-standard-104-v1.0',
      profile,
      answers,
      consent: true,
    }, { 'X-Requested-With': 'DEPIN' })
    const submitted = await handleStudentAssessmentRequest(submission, {
      db,
      cipher: new Cipher({ test: encryptionKey }, 'test'),
      accessCodeSecret,
      allowedOrigin: origin,
      remoteAddress: '198.51.100.80',
    })
    expect(submitted.status).toBe(200)
    const receipt = await submitted.json()
    expect(Object.keys(receipt).sort()).toEqual(['access_code', 'submitted_at'])

    const unlocked = await preview(context(requestFor('/api/preview', { access_code: agentCode }, { 'CF-Connecting-IP': '198.51.100.81' }), env))
    expect(unlocked.status).toBe(200)
    const setCookie = unlocked.headers.get('set-cookie') || ''
    const cookie = setCookie.split(';', 1)[0]
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Strict')
    const status = await preview(context(new Request(`${origin}/api/preview`, { headers: { origin, cookie } }), env))
    expect(await status.json()).toEqual({ authenticated: true })

    const resolved = await resolveRoute(context(requestFor('/api/customer/assessment/resolve', { access_code: receipt.access_code }, { cookie, 'CF-Connecting-IP': '198.51.100.82' }), env))
    expect(resolved.status).toBe(200)
    const record = await resolved.json()
    expect(record.profile).toEqual(profile)
    expect(record.answers).toEqual(answers)
    expect(Object.keys(record.answers)).toHaveLength(104)
    expect(Object.values(record.result.scores).reduce((count, dimensions) => count + Object.keys(dimensions).length, 0)).toBe(19)
    expect(record.integrity).toEqual({ answers_complete: true, score_dimensions: 19, version_matches: true })
    expect(db.raw.prepare('SELECT count(*) AS n FROM assessment_submissions').get().n).toBe(1)
  })

  it('denies student lookup without the Agent session even when the local preview bypass is set', async () => {
    const protectedEnv = { ...env, PREVIEW_PROTECTION_DISABLED: 'true' }
    const response = await resolveRoute(context(requestFor('/api/customer/assessment/resolve', { access_code: 'DP-AAAAAAAA-AAAA-AAAA-AAAA-AAAA' }, { 'CF-Connecting-IP': '198.51.100.83' }), protectedEnv))
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ error: 'agent_session_required', code_required: true })
  })

  it('persists Agent access-code failures across Pages requests and blocks the sixth attempt', async () => {
    for (let index = 0; index < 5; index += 1) {
      const response = await preview(context(requestFor('/api/preview', { access_code: `wrong-${index}` }, { 'CF-Connecting-IP': '198.51.100.84' }), env))
      expect(response.status).toBe(401)
    }
    const blocked = await preview(context(requestFor('/api/preview', { access_code: agentCode }, { 'CF-Connecting-IP': '198.51.100.84' }), env))
    expect(blocked.status).toBe(429)
    expect(db.raw.prepare('SELECT count,reset_at FROM agent_access_attempts').get().count).toBe(5)
  })

  it('rejects cross-origin and requests without an Agent code configuration', async () => {
    const crossOrigin = await resolveRoute(context(new Request(`${origin}/api/customer/assessment/resolve`, {
      method: 'POST', headers: { origin: 'https://attacker.invalid', 'content-type': 'application/json' }, body: JSON.stringify({ access_code: 'DP-AAAAAAAA-AAAA-AAAA-AAAA-AAAA' }),
    }), env))
    expect(crossOrigin.status).toBe(403)

    const missingSecret = await preview(context(requestFor('/api/preview', { access_code: 'anything' }), { ...env, PREVIEW_ACCESS_CODE: undefined }))
    expect(missingSecret.status).toBe(503)
    expect(await missingSecret.json()).toEqual({ error: 'agent_access_code_not_configured' })
  })
})
