import { brief } from '../career-knowledge/brief.mjs'
import { AssessmentError, normalizeAccessCode, accessCodeDigest } from './store.mjs'
import { buildCareerReport, composeMaterials } from '../career-knowledge/report.mjs'
import { requestConsultation } from '../career-knowledge/deliver.mjs'
import { buildPresentation, normalizePresentation } from './presentation.mjs'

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

function preparation(draft) {
  return brief({...draft.profile, replies:draft.replies})
}

function summary(draft) {
  const { name, school, major, grade } = draft.profile
  return { name, school, major, grade, approved: draft.approved, generated: !!draft.script }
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
      ...composeMaterials(buildCareerReport(record), null, {}), presentation:buildPresentation(record.profile,record.result.scores), edits: {}, source: '' }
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
  previous.legacy ??= !previous.edits
  // Existing live drafts receive a presentation lazily; archived versions above remain intact.
  previous.presentation ??= buildPresentation(previous.profile,record.result.scores)
  if (action === 'open' || action === 'unlock') return { id, revision: row.revision, record, draft: previous, prep:preparation(previous), versions: await versions() }

  valid(['save','generate','append','rewrite','continue','approve','shorter','warmer','professional'].includes(action))
  if (row.revision !== body.revision) throw new AssessmentError('revision_conflict', 409)
  const input = body.draft
  valid(input && ['25','30'].includes(input.duration))
  const profile = readProfile(input.profile)
  const notes = clean(input.notes, 4000)
  const duration = input.duration
  const report = buildCareerReport({ profile, result: record.result })
  const edits = { ...previous.edits }
  const profileChanged = JSON.stringify(profile) !== JSON.stringify(previous.profile)
  const sections = report.sections.map((section, i) => {
    valid(input.sections?.[i]?.id === section.id)
    const body = clean(input.sections[i].body, 16000)
    if (body !== previous.sections[i].body) edits[section.id] = body
    if (profileChanged && section.id === 'background' && !Object.hasOwn(edits, section.id)) return section
    return { ...section, body }
  })
  const script = input.script ?? ''
  valid(typeof script === 'string' && script.length <= 64000)
  const draft = {
    pending: previous.pending, replies:previous.replies || [],
    legacy: action !== 'generate' && previous.legacy,
    profile, notes, duration, sections, edits, source:previous.source, approved:action === 'approve',
    script, mode:previous.mode, coach:previous.coach, slides:previous.slides, presentation:previous.presentation,
  }
  if (input.presentation !== undefined) {
    const presentation = normalizePresentation(input.presentation)
    valid(presentation)
    draft.presentation = presentation
  }
  if (input.slides !== undefined) {
    valid(Array.isArray(input.slides) && input.slides.length <= 100)
    draft.slides = input.slides.map(page=>({title:clean(page.title,1000), body:clean(page.body,16000)}))
  }
  if (action !== 'save' && action !== 'approve') {
    const generateAll = action === 'generate'
    const form = { school:profile.school, major:profile.major, grade:profile.grade, city:profile.city,
      goal:profile.direction, experience:profile.experience, concern:profile.question, teacherNotes:notes,
      duration, scores:record.result.scores, includeMaterials:generateAll,
      focus: Object.entries(edits).map(([id, text])=> id + '　' + text).join('\n') }
    if (profile.name) form.focus = form.focus.replaceAll(profile.name, '同学')
    let prefix = '', suffix = ''
    if (generateAll) {
      draft.replies = []
      draft.pending = body.staged ? 'roles' : undefined
      if (body.staged) form.segment = 'opening'
    } else if (action === 'append') {
      valid(['roles','paths'].includes(previous.pending))
      form.segment = previous.pending
      form.context = script
      form.outline = draft.slides
      prefix = script + '\n\n'
      draft.pending = previous.pending === 'roles' ? 'paths' : undefined
    } else if (action === 'continue' || action === 'rewrite') {
      const { start, end } = body
      valid(Number.isSafeInteger(start) && start >= 0 && start <= script.length)
      prefix = script.slice(0,start)
      form.segment = action
      form.replies = draft.replies
      if (action === 'continue') {
        form.answer = clean(body.answer,2000)
        valid(form.answer && prefix.trim())
        form.context = prefix
        prefix += '\n\n'
        draft.replies = [...draft.replies,form.answer].slice(-8)
        draft.pending = undefined
      } else {
        valid(Number.isSafeInteger(end) && end > start && end <= script.length)
        suffix = script.slice(end)
        form.selection = script.slice(start,end)
        form.context = prefix.slice(-2000)+'【改写位置】'+suffix.slice(0,2000)
      }
    }
    if (!generateAll && form.segment !== 'continue') form.replies = draft.replies
    const result = await requestConsultation(() =>
      generate(form, generateAll || form.segment ? 'reanalyze' : action, generateAll || form.segment ? '' : script))
    draft.script = prefix + clean(result.recommended_reply, 64000) + suffix
    valid(draft.script.length <= 64000)
    draft.mode = result.execution_path
    if ((generateAll || action === 'continue' || !draft.coach) && typeof result.coach === 'string') draft.coach = result.coach
    if (generateAll) {
      Object.assign(draft, composeMaterials(report, result.materials, edits))
      draft.source = report.source
      draft.presentation = buildPresentation(profile,record.result.scores)
    }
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
  return { id, revision, record, draft, prep:preparation(draft), versions: await versions() }
}
