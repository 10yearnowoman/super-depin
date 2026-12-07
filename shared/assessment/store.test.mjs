import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { sqliteD1 } from '../../server/sqlite-d1.mjs'
import { Cipher } from '../crm/crypto.mjs'
import questionBank from '../../assessment/student-source/questions.server.json' with { type: 'json' }
import { handleStudentAssessmentRequest, normalizeAccessCode, resolveAssessment } from './store.mjs'

const secret = 'assessment-unit-test-secret-only'
const origin = 'https://pages.test'
const employee = { corp_id: 'synthetic-corp', user_id: 'synthetic-staff' }
const answersFor = seed => Object.fromEntries(questionBank.questions.map((question, index) => [question.id, 1 + ((index * 17 + seed * 13 + index % 7) % 5)]))
const submissionFor = (key, seed = 1) => ({
  submission_key: key,
  instrument_version: 'depin-standard-104-v1.0',
  profile: { name: '虚构测试学生', school: '虚构测试学校', major: '测试专业', grade: '测试年级', city: '', direction: '', experience: '', question: '' },
  answers: answersFor(seed),
  consent: true,
})
const requestFor = (payload, ip = '203.0.113.10') => new Request(`${origin}/api/assessment/submit`, {
  method: 'POST',
  headers: { origin, host: 'pages.test', 'content-type': 'application/json', 'X-Requested-With': 'DEPIN', 'CF-Connecting-IP': ip },
  body: JSON.stringify(payload),
})

let db
let cipher

beforeEach(() => {
  const crmSchema = fs.readFileSync(new URL('../../database/002_customer_context.sql', import.meta.url), 'utf8')
  const assessmentSchema = fs.readFileSync(new URL('../../database/003_assessment.sql', import.meta.url), 'utf8')
  const accessSchema = fs.readFileSync(new URL('../../database/004_agent_access_attempts.sql', import.meta.url), 'utf8')
  db = sqliteD1(':memory:', `${crmSchema}\n${assessmentSchema}\n${accessSchema}`)
  cipher = new Cipher({ test: Buffer.from(new Uint8Array(32).fill(5)).toString('base64') }, 'test')
})

afterEach(() => db?.close())

describe('assessment access code input normalization', () => {
  it('accepts common Unicode dashes, invisible copy artifacts, full-width forms, and whitespace', () => {
    const canonical = 'DP-ABCD-EFGH-JKLM-NPQR-STUV'
    expect(normalizeAccessCode(' ＤＰ－ＡＢＣＤ–EFGH\u200b—JKLM−NPQR\uFEFF‐STUV ')).toBe(canonical)
  })

  it('still rejects characters outside the signed access-code alphabet', () => {
    expect(normalizeAccessCode('DP-ABCD-EFGH-JKLM-NPQR-STUI')).toBeNull()
  })
})

describe('Cloudflare D1 assessment flow', () => {
  it('stores one encrypted record, returns only the access code, and resolves the exact answers and scores', async () => {
    const payload = submissionFor('b735d3d8-a1ae-4a57-9de3-08324a1d30d1')
    const response = await handleStudentAssessmentRequest(requestFor(payload), {
      db, cipher, accessCodeSecret: secret, allowedOrigin: origin, remoteAddress: '203.0.113.10',
    })
    expect(response.status).toBe(200)
    const receipt = await response.json()
    expect(Object.keys(receipt).sort()).toEqual(['access_code', 'submitted_at'])
    expect(receipt.access_code).toMatch(/^DP-(?:[A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$/)

    const row = db.raw.prepare('SELECT * FROM assessment_submissions').get()
    expect(row.record_cipher).not.toContain('虚构测试学生')
    expect(row.record_cipher).not.toContain('R001')
    expect(db.raw.prepare('SELECT count(*) AS n FROM assessment_submissions').get().n).toBe(1)

    const resolved = await resolveAssessment(db, cipher, secret, receipt.access_code, employee)
    expect(resolved.profile).toEqual(payload.profile)
    expect(resolved.answers).toEqual(payload.answers)
    expect(Object.values(resolved.result.scores).reduce((sum, part) => sum + Object.keys(part).length, 0)).toBe(19)
    expect(resolved.integrity).toEqual({ answers_complete: true, score_dimensions: 19, version_matches: true })
    expect(resolved).not.toHaveProperty('submission_id')
    expect(resolved).not.toHaveProperty('student_id')
  })

  it('retries the same submission idempotently and rejects changed answers with the same key', async () => {
    const payload = submissionFor('4f6df07c-e756-4ad6-af01-9116ff1215a3')
    const first = await handleStudentAssessmentRequest(requestFor(payload), { db, cipher, accessCodeSecret: secret, allowedOrigin: origin })
    const firstReceipt = await first.json()
    const retry = await handleStudentAssessmentRequest(requestFor(payload), { db, cipher, accessCodeSecret: secret, allowedOrigin: origin })
    expect(await retry.json()).toEqual(firstReceipt)
    const changed = await handleStudentAssessmentRequest(requestFor(submissionFor(payload.submission_key, 2)), { db, cipher, accessCodeSecret: secret, allowedOrigin: origin })
    expect(changed.status).toBe(409)
    expect((await changed.json()).error).toBe('submission_key_conflict')
    expect(db.raw.prepare('SELECT count(*) AS n FROM assessment_submissions').get().n).toBe(1)
    expect(db.raw.prepare("SELECT count(*) AS n FROM assessment_access_audit WHERE event='submitted'").get().n).toBe(1)
  })

  it('rejects cross-origin requests and rate-limits random submission keys without storing the source IP', async () => {
    const crossOrigin = new Request(`${origin}/api/assessment/submit`, {
      method: 'POST', headers: { origin: 'https://attacker.test', host: 'pages.test', 'content-type': 'application/json', 'X-Requested-With': 'DEPIN' }, body: '{}',
    })
    expect((await handleStudentAssessmentRequest(crossOrigin, { db, cipher, accessCodeSecret: secret, allowedOrigin: origin })).status).toBe(403)
    for (let index = 0; index < 20; index += 1) {
      const key = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
      const response = await handleStudentAssessmentRequest(requestFor(submissionFor(key, index)), {
        db, cipher, accessCodeSecret: secret, allowedOrigin: origin, remoteAddress: '198.51.100.11',
      })
      expect(response.status).toBe(200)
    }
    const limited = await handleStudentAssessmentRequest(requestFor(submissionFor('00000000-0000-4000-8000-000000000021', 21)), {
      db, cipher, accessCodeSecret: secret, allowedOrigin: origin, remoteAddress: '198.51.100.11',
    })
    expect(limited.status).toBe(429)
    expect(db.raw.prepare('SELECT count(*) AS n FROM assessment_submit_limits').get().n).toBe(1)
    expect(db.raw.prepare('SELECT ip_key FROM assessment_submit_limits').get().ip_key).not.toContain('198.51.100.11')
  })

  it('trims profile text before measuring length and still rejects 41 characters', async () => {
    const padded = submissionFor('6a1d4c2e-1b70-4f5a-9c33-0b5e8d7a1111')
    padded.profile = { ...padded.profile, name: ` ${'测'.repeat(40)} `, school: ' 虚构测试学校 ' }
    const accepted = await handleStudentAssessmentRequest(requestFor(padded), { db, cipher, accessCodeSecret: secret, allowedOrigin: origin, remoteAddress: '203.0.113.40' })
    expect(accepted.status).toBe(200)
    const receipt = await accepted.json()
    const resolved = await resolveAssessment(db, cipher, secret, receipt.access_code, employee)
    expect(resolved.profile.name).toBe('测'.repeat(40))
    expect(resolved.profile.school).toBe('虚构测试学校')

    const tooLong = submissionFor('6a1d4c2e-1b70-4f5a-9c33-0b5e8d7a2222')
    tooLong.profile = { ...tooLong.profile, name: '测'.repeat(41) }
    const rejected = await handleStudentAssessmentRequest(requestFor(tooLong), { db, cipher, accessCodeSecret: secret, allowedOrigin: origin, remoteAddress: '203.0.113.41' })
    expect(rejected.status).toBe(422)
    expect((await rejected.json()).error).toBe('profile_invalid')
  })

  it('names a missing assessment table instead of treating the submission as invalid input', async () => {
    const bare = sqliteD1(':memory:')
    try {
      const response = await handleStudentAssessmentRequest(requestFor(submissionFor('6a1d4c2e-1b70-4f5a-9c33-0b5e8d7a3333')), {
        db: bare, cipher, accessCodeSecret: secret, allowedOrigin: origin, remoteAddress: '203.0.113.42',
      })
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ error: 'assessment_schema_missing', migration: 'database/003_assessment.sql' })
    } finally {
      bare.close()
    }
  })
})
