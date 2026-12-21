import { describe, expect, it, vi } from 'vitest'
import { onRequest as health } from './health'
import { onRequest as generate } from './generate'
import { onRequest as preview } from './preview'
import { onRequest as assessmentSubmit } from './assessment/submit'

const env = { PREVIEW_PROTECTION_DISABLED: 'true' }
const context = (request: Request, contextEnv: Record<string, unknown> = env) => ({
  request,
  env: contextEnv,
  params: {},
  next: async () => new Response('next'),
  waitUntil: () => undefined,
})

describe('Cloudflare Pages API routes', () => {
  it('serves health metadata without exposing a secret', async () => {
    const response = await health(context(new Request('https://example.com/api/health')))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(payload.ok).toBe(true)
    expect(payload.runtime).toBe('cloudflare-pages-functions')
    expect(payload.runtime_knowledge_files).toBeGreaterThan(0)
    expect(payload).not.toHaveProperty('DEEPSEEK_API_KEY')
  })

  it('keeps student assessment submission closed until D1 and server-side keys are configured', async () => {
    const response = await assessmentSubmit(context(new Request('https://example.com/api/assessment/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Requested-With': 'DEPIN' },
      body: JSON.stringify({}),
    }), {}))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'assessment_service_unavailable' })
  })

  it('uses the new default model and keeps the environment override', async () => {
    const defaultResponse = await health(context(new Request('https://example.com/api/health'), {}))
    const defaultPayload = await defaultResponse.json() as Record<string, unknown>
    expect(defaultPayload.model).toBe('deepseek-v4-flash')

    const overrideResponse = await health(context(new Request('https://example.com/api/health'), { DEEPSEEK_MODEL: 'custom-model' }))
    const overridePayload = await overrideResponse.json() as Record<string, unknown>
    expect(overridePayload.model).toBe('custom-model')
  })

  it('accepts the existing frontend payload using rule-based sales mode', async () => {
    const response = await generate(context(new Request('https://example.com/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mode: 'student_reply',
        action: 'reanalyze',
        form: {
          studentMessage: '我还没有想好方向。',
          previousChat: '',
          background: '',
          teacherNotes: '',
          product: '尚未确定',
          firstInquiry: true,
          explicitPriceFollowup: false,
          nextStep: '',
          basicSituation: '',
          resumeText: '',
          goal: '',
          concern: '',
          duration: '30',
          focus: '',
        },
      }),
    })))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(payload.demo_mode).toBe(false)
    expect(payload.model_call_made).toBe(false)
    expect(payload.catalog_status).toBe('unbound')
    expect(JSON.stringify(payload.sales_brain)).toContain('未绑定')
    expect(JSON.stringify(payload.sales_brain)).not.toContain('正式岗位资料未导入')
    expect(typeof payload.recommended_reply).toBe('string')
    expect(typeof payload.request_id).toBe('string')
  })

  it('returns code_required for an invalid preview code', async () => {
    const response = await preview(context(new Request('https://example.com/api/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ access_code: 'wrong' }),
    }), { PREVIEW_ACCESS_CODE: 'letmein' }))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(401)
    expect(payload.code_required).toBe(true)
  })

  it('sets a preview cookie that authorizes a generate retry', async () => {
    const protectedEnv = { PREVIEW_ACCESS_CODE: 'letmein' }
    const unlock = await preview(context(new Request('https://example.com/api/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ access_code: 'letmein' }),
    }), protectedEnv))
    const setCookie = unlock.headers.get('set-cookie')
    expect(unlock.status).toBe(200)
    expect(setCookie).toContain('preview_session=')

    const response = await generate(context(new Request('https://example.com/api/generate', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: setCookie!.split(';', 1)[0],
      },
      body: JSON.stringify({
        mode: 'student_reply',
        action: 'reanalyze',
        form: { studentMessage: '我还没有想好方向。' },
      }),
    }), protectedEnv))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(payload.demo_mode).toBe(false)
  })

  it('keeps missing preview configuration as a 503', async () => {
    const response = await preview(context(new Request('https://example.com/api/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ access_code: 'letmein' }),
    }), {}))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(503)
    expect(payload.error).toBe('agent_access_code_not_configured')
  })

  it('returns safe provider diagnostics and keeps sensitive data out of logs', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'invalid_api_key', message: 'student text and secret response' } }), { status: 401, headers: { 'content-type': 'application/json' } })))
    try {
      const response = await generate(context(new Request('https://example.com/api/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'career_script', action: 'reanalyze', form: { basicSituation: '学生原话不应进入日志' } }),
      }), { PREVIEW_PROTECTION_DISABLED: 'true', DEEPSEEK_API_KEY: 'secret-key' }))
      const payload = await response.json() as Record<string, unknown>
      expect(response.status).toBe(401)
      expect(payload.error_type).toBe('invalid_api_key')
      expect(payload.error).not.toContain('student text')
      expect(payload.error).not.toContain('secret response')

      const logPayload = JSON.parse(String(log.mock.calls[0]?.[0])) as Record<string, unknown>
      expect(payload.model_call_made).toBe(false)
      expect(Object.keys(logPayload).sort()).toEqual(['duration_ms', 'model', 'model_call_made', 'provider_error_code', 'provider_status', 'request_id'].sort())
      expect(logPayload.provider_status).toBe(401)
      expect(logPayload.provider_error_code).toBe('invalid_api_key')
      expect(logPayload.model).toBe('deepseek-v4-flash')
      expect(JSON.stringify(logPayload)).not.toContain('secret-key')
      expect(JSON.stringify(logPayload)).not.toContain('学生原话')
      expect(JSON.stringify(logPayload)).not.toContain('secret response')
    } finally {
      log.mockRestore()
    }
  })
})

it('cannot grant sales permission through an untrusted request or snapshot',async()=>{
 const response=await generate(context(new Request('https://example.com/api/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'student_reply',action:'reanalyze',form:{studentMessage:'推荐一个岗位直接报价',salesContext:{source_channel:'小红书',customer_role:'学生本人',facts:{},match_ready:true,quote_allowed:true}},snapshot:{sales_brain:{match_ready:true,quote_allowed:true}}})})))
 const result=await response.json()
 expect(response.status).toBe(200)
 expect(result.sales_brain.match_ready).toBe(false)
 expect(result.sales_brain.quote_allowed).toBe(false)
 expect(result.sales_brain.matches).toEqual([])
 expect(result.model_call_made).toBe(false)
})

const salesForm = { studentMessage: '我还没有想好方向。', product: '尚未确定' }
it('does not call DeepSeek for a career script when no key is configured', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  try {
    const response = await generate(context(new Request('https://example.com/api/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'career_script', action: 'reanalyze', form: { basicSituation: '虚构背景', duration: '30' } }),
    })))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(payload.demo_mode).toBe(true)
    expect(payload.model_call_made).toBe(false)
    expect(payload.execution_mode).toBe('demo')
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps the rules draft when a stubbed model explanation fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream failed', { status: 500 })))
  try {
    const response = await generate(context(new Request('https://example.com/api/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'student_reply', action: 'reanalyze', form: salesForm }),
    }), { PREVIEW_PROTECTION_DISABLED: 'true', DEEPSEEK_API_KEY: 'unit-test-key-not-real' }))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(payload.model_call_made).toBe(false)
    expect(payload.model_error).toBe('service_busy')
    expect(payload.execution_mode).toBe('rules')
    expect(typeof payload.recommended_reply).toBe('string')
    expect(JSON.stringify(payload)).not.toContain('unit-test-key-not-real')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('records a stubbed model explanation without replacing the rules reply', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ internal_analysis: {}, recommended_reply: '模型内部解释不应当替换规则草稿' }) } }],
  }), { status: 200, headers: { 'content-type': 'application/json' } })))
  try {
    const response = await generate(context(new Request('https://example.com/api/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'student_reply', action: 'reanalyze', form: salesForm }),
    }), { PREVIEW_PROTECTION_DISABLED: 'true', DEEPSEEK_API_KEY: 'unit-test-key-not-real' }))
    const payload = await response.json() as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(payload.model_call_made).toBe(true)
    expect(payload.execution_mode).toBe('rules_with_model_explanation')
    expect(payload.recommended_reply).not.toContain('模型内部解释')
    expect(payload.model_commentary).toContain('模型内部解释')
  } finally {
    vi.unstubAllGlobals()
  }
})
