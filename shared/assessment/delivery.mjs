import { AssessmentError, normalizeAccessCode, accessCodeDigest } from './store.mjs'
import { buildCareerReport } from '../career-knowledge/report.mjs'
import { runProbes, profileFromForm } from '../career-knowledge/probes.mjs'
import { evaluateDelivery } from '../career-knowledge/quality.mjs'
import { assertCareerDelivery } from '../sales.mjs'

function valid(condition) {
  if (!condition) throw new AssessmentError('invalid_request', 400)
}

function clean(value, limit) {
  valid(typeof value === 'string' && value.length <= limit)
  return value.trim()
}

function readProfile(profile) {
  valid(profile)
  const fields = { name: 80, school: 200, major: 200, grade: 80, city: 200, direction: 500, experience: 4000, question: 2000 }
  const data = Object.fromEntries(Object.entries(fields).map(([key, limit]) => [key, clean(profile[key] ?? '', limit)]))
  valid(data.name && data.major && data.school && data.grade)
  return data
}

async function directory(db, cipher, offset) {
  valid(Number.isSafeInteger(offset) && offset >= 0)
  const { results } = await db.prepare('SELECT id,updated_at,summary_cipher FROM assessment_delivery ORDER BY updated_at DESC,id LIMIT 51 OFFSET ?').bind(offset).all()
  const rows = await Promise.all(results.slice(0, 50).map(async row => ({
    id: row.id, updated: row.updated_at,
    ...await cipher.open(row.summary_cipher, 'summary:' + row.id),
  })))
  return { rows, more: results.length > 50 }
}

function summary(draft) {
  const { name, school, major, grade } = draft.profile
  return { name, school, major, grade, approved: draft.approved, generated: !!draft.script }
}

function checkReport(sections) {
  for (const { body } of sections) {
    try { assertCareerDelivery(body) } catch { return false }
    if (!body || /职业适配率|匹配度\s*\d|保证录用|保证入职/.test(body)) return false
  }
  return true
}

export async function deliveryRequest(body, { db, cipher, secret, resolve, generate }) {
  const { action } = body
  if (action === 'list') return directory(db, cipher, body.offset ?? 0)
  let id = body.id
  if (action === 'unlock') {
    const code = normalizeAccessCode(body.access_code)
    if (!code) throw new AssessmentError('invalid_access_code', 400)
    const record = await resolve(code)
    id = await accessCodeDigest(code, secret)
    const draft = { profile: readProfile(record.profile), notes: '', duration: '30', script: '', approved: false,
      sections: record.career_report.sections, source: record.career_report.source, logs: record.career_report.probe_log || [] }
    const original = { profile: record.profile, answers: record.answers, result: record.result,
      instrument_version: record.instrument_version, submitted_at: record.submitted_at }
    await db.prepare('INSERT INTO assessment_delivery (id,record_cipher,summary_cipher,draft_cipher,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
      .bind(id, await cipher.seal(original, 'original:' + id), await cipher.seal(summary(draft), 'summary:' + id),
        await cipher.seal(draft, 'draft:' + id + ':0'), Date.now()).run()
  }
  valid(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))
  const row = await db.prepare('SELECT * FROM assessment_delivery WHERE id=?').bind(id).first()
  if (!row) throw new AssessmentError('assessment_not_found', 404)
  const record = await cipher.open(row.record_cipher, 'original:' + id)
  const previous = await cipher.open(row.draft_cipher, 'draft:' + id + ':' + row.revision)
  if (action === 'version') {
    valid(Number.isSafeInteger(body.revision))
    const version = await db.prepare('SELECT draft_cipher FROM assessment_delivery_versions WHERE id=? AND revision=?').bind(id, body.revision).first()
    if (!version) throw new AssessmentError('assessment_not_found', 404)
    return { draft: await cipher.open(version.draft_cipher, 'draft:' + id + ':' + body.revision) }
  }
  const versions = async () => (await db.prepare('SELECT revision,published_at FROM assessment_delivery_versions WHERE id=? ORDER BY revision DESC').bind(id).all()).results
  if (action === 'open' || action === 'unlock') return { id, revision: row.revision, record, draft: previous, versions: await versions() }

  valid(['save','generate','approve','shorter','warmer','professional'].includes(action))
  if (row.revision !== body.revision) throw new AssessmentError('revision_conflict', 409)
  const input = body.draft
  valid(input && ['25','30'].includes(input.duration))
  const profile = readProfile(input.profile)
  const notes = clean(input.notes, 4000)
  const duration = input.duration
  const profileChanged = JSON.stringify(profile) !== JSON.stringify(previous.profile)
  const changed = profileChanged || notes !== previous.notes
  const report = buildCareerReport({ profile, result: record.result })
  const baseline = profileChanged ? buildCareerReport({profile:previous.profile, result:record.result}) : report
  const sections = report.sections.map((section, i) => {
    valid(input.sections?.[i]?.id === section.id)
    const body = clean(input.sections[i].body, 16000)
    // Refresh generated chapters while retaining the teacher's own revisions.
    return body === baseline.sections[i].body ? section : { ...section, body }
  })
  const changedReport = JSON.stringify(sections) !== JSON.stringify(previous.sections)
  const stale = changed || changedReport || duration !== previous.duration
  const draft = { profile, notes, duration, sections, source: report.source, approved: false,
    script: stale || !previous.script ? '' : clean(input.script, 64000), logs: report.probe_log, mode: stale ? '' : previous.mode }
  const form = { school: profile.school, major: profile.major, grade: profile.grade, city: profile.city,
    goal: profile.direction, experience: profile.experience, concern: profile.question, teacherNotes: notes,
    duration, scores: record.result.scores, focus: sections.map(s => s.title + '：' + s.body).join('\n').replaceAll(profile.name, '同学') }
  const normalized = profileFromForm(form)
  const probe = runProbes(normalized)
  if (action !== 'save' && action !== 'approve') {
    if (action !== 'generate' && !draft.script) throw new AssessmentError('analysis_required', 409)
    const result = await generate(form, action === 'generate' ? 'reanalyze' : action, draft.script)
    draft.script = clean(result.recommended_reply, 64000)
    draft.mode = result.execution_path
    draft.logs = result.probe_log
  } else if (!stale && previous.logs) draft.logs = previous.logs
  if (draft.script) {
    draft.review = evaluateDelivery(draft.script, { ...probe, logs: draft.logs }, normalized)
    draft.issues = [...new Set([...draft.review.gates, ...draft.review.quality_items]
      .filter(g => g.result === '未通过').map(g => g.evidence))]
    if (!checkReport(sections)) draft.issues.push('请核对报告内容及销售用语')
    try { assertCareerDelivery(draft.script) } catch { draft.issues.push('请移除逐字稿中的销售用语') }
  }
  if (action === 'approve') {
    if (!draft.script || draft.issues.length || body.reviewed !== true) throw new AssessmentError('review_required', 422)
    draft.approved = true
  }
  const revision = row.revision + 1
  const now = Date.now()
  const encrypted = await cipher.seal(draft, 'draft:' + id + ':' + revision)
  const update = db.prepare('UPDATE assessment_delivery SET draft_cipher=?,summary_cipher=?,revision=?,updated_at=? WHERE id=? AND revision=?')
    .bind(encrypted, await cipher.seal(summary(draft), 'summary:' + id), revision, now, id, row.revision)
  const batch = [update]
  if (draft.approved) {
    // Only publish when the compare-and-swap installed this exact ciphertext.
    batch.push(db.prepare('INSERT INTO assessment_delivery_versions SELECT id,revision,updated_at,draft_cipher FROM assessment_delivery WHERE id=? AND revision=? AND draft_cipher=?')
      .bind(id, revision, encrypted))
  }
  const [write] = await db.batch(batch)
  if (write.meta.changes !== 1) throw new AssessmentError('revision_conflict', 409)
  return { id, revision, record, draft, versions: await versions() }
}
