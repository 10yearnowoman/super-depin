import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
const STORAGE_KEY = 'depin:assessment:prototype:v1'
const questionBank = JSON.parse(readFileSync(new URL('./questions.server.json', import.meta.url), 'utf8'))
const profile = {
  name: '林同学',
  school: '测试大学',
  major: '新闻学',
  grade: '大二',
  city: '北京',
  direction: '传媒运营',
  experience: '虚构测试经历',
  question: '测试目标岗位',
}

function createPage(state, fetcher = async () => { throw new Error('Unexpected fetch') }, { disableRandomUUID = false, disableStructuredClone = false, speedUpSubmissionTimeout = false, newAssessment = false } = {}) {
  return new JSDOM(html, {
    url: 'http://127.0.0.1/assessment' + (newAssessment ? '?new=1' : ''),
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
      window.structuredClone = disableStructuredClone ? undefined : globalThis.structuredClone
      if (disableRandomUUID) Object.defineProperty(window.crypto, 'randomUUID', { value: undefined, configurable: true })
      if (speedUpSubmissionTimeout) {
        const originalSetTimeout = window.setTimeout.bind(window)
        window.setTimeout = (callback, delay, ...args) => originalSetTimeout(callback, delay === 30_000 ? 0 : delay, ...args)
      }
      window.scrollTo = () => {}
      window.confirm = () => true
      window.fetch = fetcher
      window.HTMLElement.prototype.scrollIntoView = () => {}
    },
  })
}

function completeReviewState({ consent = false, question = '' } = {}) {
  return {
    stage: 'review',
    section: 2,
    page: 4,
    profile: { ...profile, question },
    answers: Object.fromEntries(questionBank.questions.map((item, index) => [item.id, (index % 5) + 1])),
    consent,
    code: '',
    finishedAt: null,
    submissionKey: 'b9ce7482-13ef-4d48-9f69-b2b65238105a',
  }
}

async function waitFor(predicate) {
  for (let i = 0; i < 100; i += 1) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Timed out waiting for the student page')
}

test('unsubmitted answers survive page reload on the same device', () => {
  const page = createPage({
    stage: 'test',
    section: 0,
    page: 0,
    profile,
    answers: { R001: 4, R006: 2 },
    consent: false,
    code: '',
    finishedAt: null,
    submissionKey: 'be9a0b7f-93b2-4555-b610-f2f62666c8c7',
  })

  const saved = page.window.document.querySelector('[data-answer="R001"][data-val="4"]')
  assert.equal(saved.getAttribute('aria-pressed'), 'true')
  page.window.document.querySelector('[data-answer="R011"][data-val="5"]').click()
  const draft = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(draft.answers.R001, 4)
  assert.equal(draft.answers.R006, 2)
  assert.equal(draft.answers.R011, 5)
  page.window.close()

  const reloaded = createPage(draft)
  assert.equal(reloaded.window.document.querySelector('[data-answer="R001"][data-val="4"]').getAttribute('aria-pressed'), 'true')
  assert.equal(reloaded.window.document.querySelector('[data-answer="R011"][data-val="5"]').getAttribute('aria-pressed'), 'true')
  reloaded.window.close()
})

test('fallback submission key keeps the UUID format required by the server', () => {
  const page = createPage(null, undefined, { disableRandomUUID: true, disableStructuredClone: true })
  page.window.document.getElementById('start').click()
  const saved = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.match(saved.submissionKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  page.window.close()
})

test('failed network retry resends the same complete submission; success displays only the server code', async () => {
  const key = '896f5b38-33b0-4b1e-a112-4af10b110826'
  const requests = []
  let calls = 0
  const page = createPage({
    stage: 'welcome',
    section: 0,
    page: 0,
    profile: { name: '', school: '', major: '', grade: '', city: '', direction: '', experience: '', question: '' },
    answers: {},
    consent: false,
    code: '',
    finishedAt: null,
    submissionKey: key,
  }, async (url, init) => {
    calls += 1
    requests.push({ url, init, body: JSON.parse(init.body) })
    if (calls <= 2) throw new TypeError('Failed to fetch')
    return {
      ok: true,
      json: async () => ({ access_code: 'DP-ABCD-EFGH-JKLM-NPQR-STUV', submitted_at: 1793836800 }),
    }
  })

  page.window.document.getElementById('start').click()
  for (const [name, value] of Object.entries(profile)) page.window.document.getElementById('f_' + name).value = value
  page.window.document.getElementById('profileNext').click()
  let answered = 0
  while (!page.window.document.getElementById('submit')) {
    const questions = [...page.window.document.querySelectorAll('.question')]
    assert.ok(questions.length > 0)
    for (const question of questions) {
      const value = (answered % 5) + 1
      question.querySelector('[data-val="' + value + '"]').click()
      answered += 1
    }
    page.window.document.getElementById('next').click()
  }
  assert.equal(answered, 104)
  page.window.document.getElementById('consent').click()
  const completedDraft = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(Object.keys(completedDraft.answers).length, 104)

  page.window.document.getElementById('submit').click()
  await waitFor(() => page.window.document.getElementById('submit')?.textContent.includes('重试提交'))
  assert.equal(page.window.document.getElementById('submit').disabled, false)
  assert.match(page.window.document.getElementById('err').textContent, /网络连接中断/)
  const draftAfterFailure = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(Object.keys(draftAfterFailure.answers).length, 104)
  assert.equal(draftAfterFailure.submissionKey, key)

  page.window.document.getElementById('submit').click()
  await waitFor(() => page.window.document.getElementById('doneCode')?.textContent === 'DP-ABCD-EFGH-JKLM-NPQR-STUV')
  assert.equal(calls, 3)
  assert.ok(requests.every(request => request.url === '/api/assessment/submit'))
  assert.equal(requests[0].body.submission_key, key)
  for (const request of requests.slice(1)) assert.deepEqual(requests[0].body, request.body)
  assert.equal(Object.keys(requests[0].body.answers).length, 104)
  assert.equal(requests[0].body.consent, true)

  const visible = page.window.document.getElementById('app').textContent
  assert.match(visible, /DP-ABCD-EFGH-JKLM-NPQR-STUV/)
  assert.doesNotMatch(visible, /得分：|RIASEC|外向性|人格标签|推荐职业/)
  const savedReceipt = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(savedReceipt.stage, 'complete')
  assert.deepEqual(savedReceipt.answers, {})
  assert.equal(savedReceipt.code, 'DP-ABCD-EFGH-JKLM-NPQR-STUV')
  assert.equal(savedReceipt.profile.name, '')
  assert.equal(page.window.document.querySelectorAll('#app button').length, 1)
  assert.equal(page.window.document.querySelector('#app button').id, 'copyCode')
  const next = createPage(savedReceipt, undefined, {newAssessment:true})
  const restarted = JSON.parse(next.window.localStorage.getItem(STORAGE_KEY))
  next.window.close()
  assert.equal(restarted.stage, 'welcome')
  assert.equal(restarted.code, '')
  assert.notEqual(restarted.submissionKey, key)
  assert.deepEqual(restarted.answers, {})
  page.window.close()
})

test('104 answers and required profile enable submit after consent while optional question stays blank', async () => {
  const requests = []
  const page = createPage(completeReviewState(), async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) })
    return { ok: true, status: 200, json: async () => ({ access_code: 'DP-ABCD-EFGH-JKLM-NPQR-STUV', submitted_at: 1793836800 }) }
  })

  const button = page.window.document.getElementById('submit')
  assert.equal(button.disabled, true)
  page.window.document.getElementById('consent').click()
  assert.equal(button.disabled, false)
  button.click()
  await waitFor(() => page.window.document.getElementById('doneCode')?.textContent === 'DP-ABCD-EFGH-JKLM-NPQR-STUV')

  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/api/assessment/submit')
  assert.equal(Object.keys(requests[0].body.answers).length, 104)
  assert.equal(requests[0].body.profile.question, '')
  assert.equal(requests[0].body.consent, true)
  assert.match(page.window.document.getElementById('app').textContent, /DP-ABCD-EFGH-JKLM-NPQR-STUV/)
  assert.doesNotMatch(page.window.document.getElementById('app').textContent, /FINAL REVIEW|RIASEC|评分：|外向性/)
  page.window.close()
})

test('submission disables duplicate clicks and shows a retryable Chinese error for a server failure', async () => {
  let resolveRequest
  let calls = 0
  const page = createPage(completeReviewState(), () => {
    calls += 1
    return new Promise(resolve => { resolveRequest = resolve })
  })
  page.window.document.getElementById('consent').click()
  const button = page.window.document.getElementById('submit')
  button.click()
  assert.equal(button.disabled, true)
  assert.equal(button.textContent, '正在提交…')
  button.click()
  assert.equal(calls, 1)
  const unavailable = { ok: false, status: 503, json: async () => ({ error: 'assessment_service_unavailable' }) }
  resolveRequest(unavailable)
  await waitFor(() => calls === 2)
  resolveRequest(unavailable)
  await waitFor(() => button.textContent.includes('重试提交'))
  assert.equal(button.disabled, false)
  assert.match(page.window.document.getElementById('err').textContent, /保存服务暂不可用.*HTTP 503/)
  const saved = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(Object.keys(saved.answers).length, 104)
  assert.equal(saved.submissionKey, 'b9ce7482-13ef-4d48-9f69-b2b65238105a')
  page.window.close()
})

test('an aborted submission recovers from the stuck state and keeps the draft retryable', async () => {
  const page = createPage(completeReviewState({ consent: true }), (_url, init) => new Promise((resolve, reject) => {
    if (init.signal.aborted) {
      const error = new Error('aborted')
      error.name = 'AbortError'
      reject(error)
      return
    }
    init.signal.addEventListener('abort', () => {
      const error = new Error('aborted')
      error.name = 'AbortError'
      reject(error)
    }, { once: true })
  }), { speedUpSubmissionTimeout: true })

  page.window.document.getElementById('submit').click()
  await waitFor(() => page.window.document.getElementById('submit')?.textContent.includes('重试提交'))
  assert.equal(page.window.document.getElementById('submit').disabled, false)
  assert.match(page.window.document.getElementById('err').textContent, /超过30秒/)
  const saved = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(Object.keys(saved.answers).length, 104)
  assert.equal(saved.submissionKey, 'b9ce7482-13ef-4d48-9f69-b2b65238105a')
  page.window.close()
})

test('a 41-character name is blocked before submit and the local draft stays', async () => {
  let calls = 0
  const state = completeReviewState({ consent: true })
  state.profile = { ...state.profile, name: '名'.repeat(41) }
  const page = createPage(state, async () => { calls += 1; throw new Error('Unexpected fetch') })
  page.window.document.getElementById('submit').click()
  await waitFor(() => page.window.document.getElementById('err')?.textContent.includes('姓名超出40字'))
  assert.equal(calls, 0)
  const saved = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(Object.keys(saved.answers).length, 104)
  assert.equal(saved.profile.name, '名'.repeat(41))
  page.window.close()
})

test('profile fields are trimmed before the length check and an over-long experience is kept locally', async () => {
  const requests = []
  const state = completeReviewState({ consent: true })
  state.profile = { ...state.profile, name: '  林同学  ', school: '  测试大学  ' }
  const page = createPage(state, async (_url, init) => {
    requests.push(JSON.parse(init.body))
    return { ok: true, status: 200, json: async () => ({ submitted_at: 1 }) }
  })
  page.window.document.getElementById('submit').click()
  await waitFor(() => requests.length === 2 && page.window.document.getElementById('err')?.textContent.includes('有效访问码'))
  assert.equal(requests[0].profile.name, '林同学')
  assert.equal(requests[0].profile.school, '测试大学')
  const trimmedDraft = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(trimmedDraft.profile.name, '林同学')
  assert.equal(Object.keys(trimmedDraft.answers).length, 104)
  page.window.close()

  let blockedCalls = 0
  const blocked = completeReviewState({ consent: true })
  blocked.profile = { ...blocked.profile, experience: '经'.repeat(1201), question: '问'.repeat(1001) }
  const blockedPage = createPage(blocked, async () => { blockedCalls += 1; throw new Error('Unexpected fetch') })
  blockedPage.window.document.getElementById('submit').click()
  await waitFor(() => blockedPage.window.document.getElementById('err')?.textContent.includes('经历超出1200字'))
  assert.equal(blockedCalls, 0)
  const saved = JSON.parse(blockedPage.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(saved.profile.experience.length, 1201)
  assert.equal(Object.keys(saved.answers).length, 104)
  blockedPage.window.close()
})

test('an out-of-range answer does not submit and does not clear local answers', async () => {
  let calls = 0
  const state = completeReviewState({ consent: true })
  state.answers.R001 = 6
  const page = createPage(state, async () => { calls += 1; throw new Error('Unexpected fetch') })
  page.window.document.getElementById('submit').click()
  await waitFor(() => page.window.document.getElementById('err')?.textContent.includes('答案格式无效'))
  assert.equal(calls, 0)
  const saved = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
  assert.equal(saved.answers.R001, 6)
  assert.equal(Object.keys(saved.answers).length, 104)
  page.window.close()
})

test('a lost receipt is recovered with the original submission key while edits are paused', async () => {
  const requests = []
  let finishRetry
  const draft = completeReviewState({ consent: true })
  const page = createPage(draft, async (_url, init) => {
    requests.push(JSON.parse(init.body))
    if (requests.length === 1) {
      return { ok: true, status: 200, json: async () => { throw new SyntaxError('Truncated JSON') } }
    }
    return new Promise(resolve => { finishRetry = resolve })
  })
  try {
    const { document } = page.window
    document.getElementById('submit').click()
    assert.equal(document.getElementById('reviewBack').disabled, true)
    assert.equal(document.getElementById('consent').disabled, true)
    await waitFor(() => typeof finishRetry === 'function')
    assert.equal(requests.length, 2)
    assert.deepEqual(requests[0], requests[1])
    assert.equal(requests[1].submission_key, draft.submissionKey)
    finishRetry({ ok:true, status:200, json:async () => ({
      access_code:'DP-ABCD-EFGH-JKLM-NPQR-STUV', submitted_at:'unavailable',
    }) })
    await waitFor(() => document.getElementById('doneCode')?.textContent === 'DP-ABCD-EFGH-JKLM-NPQR-STUV')
    const receipt = JSON.parse(page.window.localStorage.getItem(STORAGE_KEY))
    assert.equal(receipt.stage, 'complete')
    assert.deepEqual(receipt.answers, {})
    const reopened = createPage(receipt)
    try {
      assert.equal(reopened.window.document.getElementById('doneCode').textContent, receipt.code)
      reopened.window.document.getElementById('copyCode').click()
      await waitFor(() => reopened.window.document.getElementById('toast').textContent.includes('长按'))
      assert.equal(reopened.window.getSelection().toString(), receipt.code)
    } finally {
      reopened.window.close()
    }
  } finally {
    page.window.close()
  }
})
