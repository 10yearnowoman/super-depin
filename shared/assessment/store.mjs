import { INSTRUMENT_VERSION, scoreAssessment } from './scoring.mjs'
import { buildCareerReport } from '../career-knowledge/report.mjs'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const QUESTION_IDS = Array.from({ length: 30 }, (_, i) => `R${String(i + 1).padStart(3, '0')}`)
  .concat(Array.from({ length: 50 }, (_, i) => `B${String(i + 1).padStart(3, '0')}`))
  .concat(Array.from({ length: 24 }, (_, i) => `V${String(i + 1).padStart(3, '0')}`))
const PROFILE_LIMITS = { name: 40, school: 100, major: 100, grade: 40, city: 100, direction: 200, experience: 1200, question: 1000 }
const PROFILE_FIELDS = Object.keys(PROFILE_LIMITS)
const CONSENT_VERSION = 'depin-assessment-privacy-v1'
const randomUUID = () => crypto.randomUUID()

export class AssessmentError extends Error {
  constructor(code, status = 400) {
    super(code)
    this.code = code
    this.status = status
  }
}

function schemaMigration(error) {
  const message = error instanceof Error ? error.message : String(error)
  if (/no such table:\s*assessment_(?:submissions|access_audit|submit_limits|resolve_limits)\b/i.test(message)) return 'database/003_assessment.sql'
  if (/no such table:\s*agent_access_attempts\b/i.test(message)) return 'database/004_agent_access_attempts.sql'
  return ''
}

function stmt(db, sql, ...values) {
  return db.prepare(sql).bind(...values)
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)))
}

function hex(bytes) {
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
}

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index)
  return difference === 0
}

export async function makeAccessCode(submissionId, secret) {
  if (!secret) throw new AssessmentError('assessment_configuration_required', 503)
  const seed = await hmac(secret, `depin-access-code-v1:${submissionId}`)
  let number = BigInt(`0x${hex(seed.subarray(0, 13))}`) >> 4n
  let digits = ''
  for (let index = 19; index >= 0; index -= 1) {
    digits += ALPHABET[Number((number >> BigInt(5 * index)) & 31n)]
  }
  return `DP-${digits.match(/.{4}/g).join('-')}`
}

export async function accessCodeDigest(value, secret) {
  if (!secret) throw new AssessmentError('assessment_configuration_required', 503)
  const canonical = value.toUpperCase().replace(/[\s-]/g, '')
  return hex(await hmac(secret, `depin-access-index-v1:${canonical}`))
}

export function normalizeAccessCode(value) {
  if (typeof value !== 'string' || value.length > 128) return null
  const canonical = value
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\s\p{Dash_Punctuation}\u2212]/gu, '')
    .toUpperCase()
  if (canonical.length !== 22 || !canonical.startsWith('DP')) return null
  if ([...canonical.slice(2)].some(character => !ALPHABET.includes(character))) return null
  return `DP-${canonical.slice(2).match(/.{4}/g).join('-')}`
}

function unicodeLength(value) {
  return [...value].length
}

function normalizeSubmission(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).some(key => !['submission_key', 'instrument_version', 'profile', 'answers', 'consent'].includes(key))) {
    throw new AssessmentError('invalid_request')
  }
  if (typeof payload.submission_key !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.submission_key)) {
    throw new AssessmentError('invalid_submission_key', 422)
  }
  if (payload.instrument_version !== INSTRUMENT_VERSION) throw new AssessmentError('instrument_version_mismatch', 422)
  if (payload.consent !== true) throw new AssessmentError('consent_required', 400)

  const rawProfile = payload.profile
  if (!rawProfile || typeof rawProfile !== 'object' || Array.isArray(rawProfile) ||
      Object.keys(rawProfile).some(key => !PROFILE_FIELDS.includes(key))) throw new AssessmentError('profile_invalid', 422)
  const profile = {}
  for (const [key, limit] of Object.entries(PROFILE_LIMITS)) {
    const value = rawProfile[key] ?? ''
    if (typeof value !== 'string') throw new AssessmentError('profile_invalid', 422)
    const trimmed = value.trim()
    if (unicodeLength(trimmed) > limit) throw new AssessmentError('profile_invalid', 422)
    profile[key] = trimmed
  }
  if (['name', 'school', 'major', 'grade'].some(key => !profile[key])) throw new AssessmentError('profile_incomplete', 422)

  const rawAnswers = payload.answers
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers) || Object.keys(rawAnswers).length !== QUESTION_IDS.length) {
    throw new AssessmentError('assessment_answers_incomplete', 422)
  }
  const answers = Object.fromEntries(QUESTION_IDS.map(id => [id, rawAnswers[id]]))
  if (Object.keys(rawAnswers).some(id => !QUESTION_IDS.includes(id))) throw new AssessmentError('assessment_answers_incomplete', 422)
  const result = scoreAssessment(answers)
  return { submissionKey: payload.submission_key.toLowerCase(), profile, answers, result }
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

async function readBySubmissionKey(db, submissionKey) {
  return stmt(db, 'SELECT * FROM assessment_submissions WHERE submission_key=?', submissionKey).first()
}

async function storedRecord(cipher, row) {
  return cipher.open(row.record_cipher, `assessment:${row.submission_id}`)
}

async function insertAudit(db, { actorKind, actorId = null, corpId = null, event, submissionId = null, occurredAt }) {
  await stmt(db, `INSERT INTO assessment_access_audit
    (audit_id,event,submission_id,actor_kind,actor_id,corp_id,occurred_at) VALUES(?,?,?,?,?,?,?)`,
  randomUUID(), event, submissionId, actorKind, actorId, corpId, occurredAt).run()
}

function receiptResponse(code, submittedAt) {
  return { access_code: code, submitted_at: submittedAt }
}

export async function submitAssessment(db, cipher, accessCodeSecret, payload, now = () => Math.floor(Date.now() / 1000)) {
  if (!db || !cipher || !accessCodeSecret) throw new AssessmentError('assessment_service_unavailable', 503)
  let submission
  try { submission = normalizeSubmission(payload) } catch (error) {
    if (error instanceof AssessmentError) throw error
    throw new AssessmentError(error?.message === 'assessment_answers_incomplete' ? 'assessment_answers_incomplete' : 'assessment_answers_invalid', 422)
  }
  const existing = await readBySubmissionKey(db, submission.submissionKey)
  if (existing) {
    const record = await storedRecord(cipher, existing)
    if (!sameJson(record.profile, submission.profile) || !sameJson(record.answers, submission.answers) ||
        !sameJson(record.result, submission.result) || existing.instrument_version !== INSTRUMENT_VERSION) {
      throw new AssessmentError('submission_key_conflict', 409)
    }
    const code = await makeAccessCode(existing.submission_id, accessCodeSecret)
    if (!constantTimeEqual(await accessCodeDigest(code, accessCodeSecret), existing.access_code_digest)) {
      throw new AssessmentError('assessment_configuration_mismatch', 503)
    }
    await insertAudit(db, { actorKind: 'student', event: 'submit_retry', submissionId: existing.submission_id, occurredAt: now() })
    return receiptResponse(code, existing.submitted_at)
  }

  const submittedAt = now()
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const submissionId = randomUUID().replaceAll('-', '')
    const studentId = `STU-${randomUUID().replaceAll('-', '').toUpperCase()}`
    const code = await makeAccessCode(submissionId, accessCodeSecret)
    const digest = await accessCodeDigest(code, accessCodeSecret)
    const record = {
      profile: submission.profile,
      answers: submission.answers,
      result: submission.result,
      instrument_version: INSTRUMENT_VERSION,
      consent_version: CONSENT_VERSION,
      consent_at: submittedAt,
    }
    const recordCipher = await cipher.seal(record, `assessment:${submissionId}`)
    try {
      await db.batch([
        stmt(db, `INSERT INTO assessment_submissions
          (submission_id,student_id,submission_key,access_code_digest,record_cipher,instrument_version,consent_version,consent_at,submitted_at)
          VALUES(?,?,?,?,?,?,?,?,?)`, submissionId, studentId, submission.submissionKey, digest, recordCipher,
        INSTRUMENT_VERSION, CONSENT_VERSION, submittedAt, submittedAt),
        stmt(db, `INSERT INTO assessment_access_audit
          (audit_id,event,submission_id,actor_kind,actor_id,corp_id,occurred_at) VALUES(?,?,?,?,?,?,?)`,
        randomUUID(), 'submitted', submissionId, 'student', null, null, submittedAt),
      ])
      return receiptResponse(code, submittedAt)
    } catch {
      const concurrent = await readBySubmissionKey(db, submission.submissionKey)
      if (concurrent) {
        const concurrentRecord = await storedRecord(cipher, concurrent)
        if (!sameJson(concurrentRecord.profile, submission.profile) || !sameJson(concurrentRecord.answers, submission.answers) ||
            !sameJson(concurrentRecord.result, submission.result)) throw new AssessmentError('submission_key_conflict', 409)
        const retryCode = await makeAccessCode(concurrent.submission_id, accessCodeSecret)
        if (!constantTimeEqual(await accessCodeDigest(retryCode, accessCodeSecret), concurrent.access_code_digest)) {
          throw new AssessmentError('assessment_configuration_mismatch', 503)
        }
        await insertAudit(db, { actorKind: 'student', event: 'submit_retry', submissionId: concurrent.submission_id, occurredAt: now() })
        return receiptResponse(retryCode, concurrent.submitted_at)
      }
      if (attempt === 4) throw new AssessmentError('assessment_service_unavailable', 503)
    }
  }
  throw new AssessmentError('assessment_service_unavailable', 503)
}

export async function resolveAssessment(db, cipher, accessCodeSecret, accessCode, employee, now = () => Math.floor(Date.now() / 1000)) {
  if (!db || !cipher || !accessCodeSecret) throw new AssessmentError('assessment_service_unavailable', 503)
  const timestamp = now()
  await consumeResolveQuota(db, employee, timestamp)
  const normalized = normalizeAccessCode(accessCode)
  if (!normalized) throw new AssessmentError('invalid_access_code', 400)
  const digest = await accessCodeDigest(normalized, accessCodeSecret)
  const row = await stmt(db, 'SELECT * FROM assessment_submissions WHERE access_code_digest=?', digest).first()
  if (!row) {
    await insertAudit(db, { actorKind: 'employee', actorId: employee.user_id, corpId: employee.corp_id, event: 'resolve_not_found', occurredAt: timestamp })
    throw new AssessmentError('assessment_not_found', 404)
  }
  let record
  try { record = await storedRecord(cipher, row) } catch {
    throw new AssessmentError('assessment_record_unavailable', 503)
  }
  if (!record?.profile || !record?.answers || Object.keys(record.answers).length !== 104 || !record.result?.scores) {
    throw new AssessmentError('assessment_record_incomplete', 503)
  }
  await insertAudit(db, { actorKind: 'employee', actorId: employee.user_id, corpId: employee.corp_id, event: 'resolved', submissionId: row.submission_id, occurredAt: timestamp })
  return {
    profile: record.profile,
    instrument_version: row.instrument_version,
    consent_version: row.consent_version,
    consent_at: row.consent_at,
    submitted_at: row.submitted_at,
    answers: record.answers,
    result: record.result,
    integrity: { answers_complete: true, score_dimensions: 19, version_matches: row.instrument_version === record.result.version },
    career_report: buildCareerReport({ profile: record.profile, result: record.result }),
  }
}

async function consumeSubmitQuota(db, accessCodeSecret, remoteAddress, now) {
  // Public submission is anonymous: arbitrary fresh UUIDs bypass idempotency, so cap writes per source.
  // Store a keyed pseudonym instead of a raw IP; the short fixed window is also bounded by cleanup.
  const ipKey = hex(await hmac(accessCodeSecret, `depin-assessment-submit-ip-v1:${remoteAddress || 'unknown'}`))
  const windowStart = Math.floor(now / 60) * 60
  await stmt(db, 'DELETE FROM assessment_submit_limits WHERE window_start<?', now - 86400).run()
  const slot = await stmt(db, `INSERT INTO assessment_submit_limits(ip_key,window_start,count) VALUES(?,?,1)
    ON CONFLICT(ip_key,window_start) DO UPDATE SET count=count+1 WHERE count<20 RETURNING count`, ipKey, windowStart).first()
  if (!slot) throw new AssessmentError('assessment_rate_limited', 429)
}

async function consumeResolveQuota(db, employee, now) {
  const windowStart = Math.floor(now / 60) * 60
  await stmt(db, 'DELETE FROM assessment_resolve_limits WHERE window_start<?', now - 86400).run()
  const slot = await stmt(db, `INSERT INTO assessment_resolve_limits(corp_id,employee_user_id,window_start,count) VALUES(?,?,?,1)
    ON CONFLICT(corp_id,employee_user_id,window_start) DO UPDATE SET count=count+1 WHERE count<30 RETURNING count`,
  employee.corp_id, employee.user_id, windowStart).first()
  if (!slot) throw new AssessmentError('assessment_rate_limited', 429)
}

export async function handleStudentAssessmentRequest(request, { db, cipher, accessCodeSecret, allowedOrigin, remoteAddress = '' }) {
  const json = (status, body) => new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  if (request.headers.get('X-Requested-With') !== 'DEPIN') return json(403, { error: 'request_not_authorized' })
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return json(415, { error: 'invalid_request' })
  const origin = request.headers.get('origin')
  if (origin && origin !== allowedOrigin) return json(403, { error: 'origin_not_allowed' })
  if (!origin && request.headers.get('host')) {
    const protocol = request.url.startsWith('https:') ? 'https' : 'http'
    if (`${protocol}://${request.headers.get('host')}` !== allowedOrigin) return json(403, { error: 'origin_not_allowed' })
  }
  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > 64000) return json(413, { error: 'request_too_large' })
  let body
  try {
    const raw = await request.text()
    if (raw.length > 64000) return json(413, { error: 'request_too_large' })
    body = JSON.parse(raw)
  } catch { return json(400, { error: 'invalid_json' }) }
  try {
    await consumeSubmitQuota(db, accessCodeSecret, remoteAddress, Math.floor(Date.now() / 1000))
    const receipt = await submitAssessment(db, cipher, accessCodeSecret, body)
    return json(200, receipt)
  } catch (error) {
    const migration = schemaMigration(error)
    if (migration) return json(503, { error: migration.endsWith('004_agent_access_attempts.sql') ? 'agent_access_rate_limit_schema_missing' : 'assessment_schema_missing', migration })
    const status = error instanceof AssessmentError ? error.status : 503
    return json(status, { error: error instanceof AssessmentError ? error.code : 'assessment_service_unavailable' })
  }
}
