import { onRequest as deliveryRoute } from '../../functions/api/delivery'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { sqliteD1 } from '../../server/sqlite-d1.mjs'
import { Cipher } from '../crm/crypto.mjs'
import { handleStudentAssessmentRequest } from './store.mjs'
import questionBank from './question-bank.mjs'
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

describe('teacher delivery archive', () => {
  it('keeps two students separate, archives free edits and restores saved versions', async () => {
    db.raw.exec(fs.readFileSync(new URL('../../database/006_assessment_delivery.sql', import.meta.url), 'utf8'))
    const ip = { 'CF-Connecting-IP': '198.51.100.92' }
    let cookie = ''
    const post = body => deliveryRoute(context(requestFor('/api/delivery', body, { cookie, ...ip })))
    async function success(body) {
      const response = await post(body)
      const data = await response.json()
      expect(response.status, JSON.stringify(data.error)).toBe(200)
      return data
    }
    expect((await post({ action:'list' })).status).toBe(401)
    const login = await preview(context(requestFor('/api/preview', { access_code:agentCode }, ip)))
    cookie = login.headers.get('set-cookie').split(';')[0]
    async function enroll(name, question) {
      const submission = requestFor('/api/assessment/submit', {
        submission_key: crypto.randomUUID(), instrument_version:'depin-standard-104-v1.0',
        profile:{ ...profile, major:'计算机科学与技术', direction:'软件开发', name, question }, answers, consent:true,
      }, { 'X-Requested-With':'DEPIN' })
      const response = await handleStudentAssessmentRequest(submission, {
        db, cipher:new Cipher({test:encryptionKey}, 'test'), accessCodeSecret, allowedOrigin:origin,
        remoteAddress:'198.51.100.93',
      })
      const { access_code } = await response.json()
      return success({ action:'unlock', access_code })
    }
    const a = await enroll('甲同学', '软件开发和校园媒体，我该怎么取舍')
    const b = await enroll('乙同学', '怎么规划下一步')
    const list = await success({action:'list'})
    expect(list.rows).toHaveLength(2)
    expect(JSON.stringify(list)).not.toMatch(/answers|access_code|校园媒体/)
    expect(JSON.stringify(db.raw.prepare('SELECT * FROM assessment_delivery').all())).not.toContain('甲同学')
    const update = (state, action, fields={}) => ({ action, id:state.id, revision:state.revision, draft:state.draft, ...fields })
    const generated = await success(update(a, 'generate'))
    expect(generated.draft).not.toHaveProperty('issues')
    expect(generated.draft).not.toHaveProperty('review')
    expect(generated.draft.script).toContain('采访')
    expect(generated.draft.script).not.toMatch(/分钟｜|Job Zone|乙同学/)
    expect((await post(update(a, 'save'))).status).toBe(409)
    const refined = await success(update(generated, 'shorter'))
    expect(refined.draft.slides).toEqual(generated.draft.slides)
    expect(refined.draft.presentation).toEqual(generated.draft.presentation)
    expect(refined.draft.presentation.pages).toHaveLength(9)
    refined.draft.script = '租房预算 2000 元，先不谈购买。'
    refined.draft.sections[5].body = '299 元的预算怎么安排？'
    const approved = await success(update(refined, 'approve'))
    expect(approved.draft.script).toBe(refined.draft.script)
    expect(approved.versions).toHaveLength(1)
    const edited = structuredClone(approved.draft)
    edited.profile.question = '软件开发和机械设计，我该怎么取舍'
    edited.sections.at(-1).body = '本周五带上课程作品和同学的反馈。'
    edited.presentation.pages[0].title = '学生自定义封面'
    const saved = await success(update(approved, 'save', {draft:edited}))
    expect(saved.draft.approved).toBe(false)
    expect(saved.draft.presentation.pages[0].title).toBe(edited.presentation.pages[0].title)
    expect(saved.draft.script).toBe(refined.draft.script)
    expect(saved.record.profile.question).toContain('校园媒体')
    expect(saved.draft.sections.at(-1).body).toBe(edited.sections.at(-1).body)
    expect(saved.draft.sections[0].body).toContain('机械设计')
    const regenerated = await success(update(saved, 'generate'))
    expect(regenerated.draft.script).toContain('机械设计')
    expect(regenerated.draft.sections[5].body).toBe(refined.draft.sections[5].body)
    expect(regenerated.draft.sections.at(-1).body).toBe(edited.sections.at(-1).body)
    expect(regenerated.draft.script).not.toContain('校园媒体')
    const history = {action:'version', id:a.id, revision:approved.revision}
    expect((await success(history)).draft.script).toBe(refined.draft.script)
    expect((await post({...history, id:b.id})).status).toBe(404)
    expect((await success({action:'open',id:b.id})).draft.script).toBe('')

    const originalFetch = globalThis.fetch
    const sent = []
    env.DEEPSEEK_API_KEY = 'test-only-key'
    try {
      globalThis.fetch = async (_url, options) => {
        sent.push(JSON.parse(options.body))
        if (sent.length === 1) return new Response('', {status:503})
        const reply = {
          recommended_reply:'下个月的房租要花 2000 元，你想怎么安排？',
          coach:'等学生回答',
          materials:{report:{path:'从已有的课设入手。'}, slides:[{title:'你的预算',body:'留在这座城市的成本'}]},
        }
        return Response.json({choices:[{message:{content:JSON.stringify(reply)}}]})
      }
      const model = await success(update(b, 'generate'))
      expect(model.revision).toBe(b.revision + 1)
      expect(model.draft.sections[6].body).toBe('从已有的课设入手。')
      expect(model.draft.slides).toEqual([{title:'你的预算',body:'留在这座城市的成本'}])
      expect(model.draft.script).toContain('2000 元')
      expect(model.draft.coach).toBe('等学生回答')
      expect(sent).toHaveLength(2)
      expect(sent[0].messages[1].content).not.toMatch(/乙同学|answers|probe_log|access_code/)
      const opening = await success(update(model,'generate',{staged:true}))
      expect(opening.draft.pending).toBe('roles')
      const resumed = await success({action:'open',id:opening.id})
      const middle = await success(update(resumed,'append'))
      expect(middle.draft.pending).toBe('paths')
      expect(middle.draft.script.startsWith(opening.draft.script)).toBe(true)
      const full = await success(update(middle,'append'))
      expect(full.draft.pending).toBeUndefined()
      expect(full.draft.script.startsWith(middle.draft.script)).toBe(true)
      const rewrite = await success(update(full,'rewrite',{start:3,end:8}))
      expect(rewrite.draft.script.endsWith(full.draft.script.slice(8))).toBe(true)
      expect((await post(update(rewrite,'continue',{start:0,answer:'想考研'}))).status).toBe(400)
      const live = await success(update(rewrite,'continue',{start:9,answer:'我更喜欢做采访'}))
      expect(live.draft.script.slice(0,9)).toBe(rewrite.draft.script.slice(0,9))
      expect(live.draft.slides).toEqual(full.draft.slides)
      expect(live.draft.presentation).toEqual(full.draft.presentation)
      expect(middle.draft.presentation).toEqual(opening.draft.presentation)
      const message = JSON.parse(sent.at(-1).messages[1].content)
      expect(message.form.context).toBe(rewrite.draft.script.slice(0,9))
      expect(message.form.answer).toBe('我更喜欢做采访')
      expect(message.form.segment).toBe('continue')
      expect(JSON.stringify(live.draft.sections)).not.toContain('我更喜欢做采访')
    } finally {
      globalThis.fetch = originalFetch
      delete env.DEEPSEEK_API_KEY
    }
  })
})
