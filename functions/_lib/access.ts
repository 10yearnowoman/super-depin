import type { Env, PagesContext } from '../types'
import { json } from './http'

const COOKIE = 'preview_session'
const SESSION_SECONDS = 60 * 60
const WINDOW_MS = 10 * 60 * 1000
const MAX_FAILURES = 5
const attempts = new Map<string, { count: number; resetAt: number }>()
const rates = new Map<string, { count: number; resetAt: number }>()

function clientKey(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown'
}

function requestCookie(request: Request, name: string): string | null {
  return request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))?.slice(name.length + 1) || null
}

function protectionDisabled(env: Env): boolean {
  return env.PREVIEW_PROTECTION_DISABLED === 'true'
}

function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  let binary = ''
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toBase64Url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)))
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)))
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function missingTable(error: unknown, table: string): boolean {
  return new RegExp(`no such table:\\s*${table}\\b`, 'i').test(errorText(error))
}

function schemaMissingResponse(request: Request, env: Env): Response {
  return json(request, env, 503, {
    error: 'agent_access_rate_limit_schema_missing',
    migration: 'database/004_agent_access_attempts.sql',
    code_evaluated: false,
  })
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left)
  const b = new TextEncoder().encode(right)
  let difference = a.length ^ b.length
  const max = Math.max(a.length, b.length)
  for (let index = 0; index < max; index += 1) difference |= (a[index] || 0) ^ (b[index] || 0)
  return difference === 0
}

async function token(secret: string, now = Date.now()): Promise<string> {
  const stamp = Math.floor(now / 1000).toString()
  const nonce = crypto.randomUUID()
  const payload = `${stamp}.${nonce}`
  return `${toBase64Url(new TextEncoder().encode(payload))}.${await hmac(secret, payload)}`
}

async function validToken(value: string | null, secret: string, now = Date.now()): Promise<boolean> {
  if (!value) return false
  const [encoded, signature] = value.split('.')
  if (!encoded || !signature) return false
  try {
    const payload = new TextDecoder().decode(fromBase64Url(encoded))
    const [stamp] = payload.split('.')
    const age = Math.floor(now / 1000) - Number(stamp)
    if (!Number.isFinite(age) || age < 0 || age > SESSION_SECONDS) return false
    const expected = await hmac(secret, payload)
    const a = new TextEncoder().encode(expected)
    const b = new TextEncoder().encode(signature)
    if (a.length !== b.length) return false
    let diff = 0
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
    return diff === 0
  } catch {
    return false
  }
}

export async function hasAgentSession(request: Request, env: Env): Promise<boolean> {
  const secret = env.PREVIEW_ACCESS_CODE
  if (!secret) return false
  return validToken(requestCookie(request, COOKIE), secret)
}

export async function requireAgentSession(context: PagesContext): Promise<Response | null> {
  const { request, env } = context
  if (!env.PREVIEW_ACCESS_CODE) return json(request, env, 503, { error: 'agent_access_code_not_configured' })
  if (await hasAgentSession(request, env)) return null
  return json(request, env, 401, { error: 'agent_session_required', code_required: true })
}

export async function requirePreview(context: PagesContext): Promise<Response | null> {
  const { request, env } = context
  if (protectionDisabled(env)) return null
  const secret = env.PREVIEW_ACCESS_CODE
  if (!secret) return json(request, env, 503, { error: '得聘Agent访问码尚未配置，请联系管理员。' })
  if (await validToken(requestCookie(request, COOKIE), secret)) return null
  return json(request, env, 401, { error: '需要输入得聘Agent访问码。', code_required: true })
}

export async function establishPreview(context: PagesContext, accessCode: string): Promise<Response> {
  const { request, env } = context
  const secret = env.PREVIEW_ACCESS_CODE
  if (!secret) return json(request, env, 503, { error: 'agent_access_code_not_configured' })
  const now = Date.now()
  const persistentKey = env.CRM_DB ? await hmacHex(secret, `depin-agent-access-ip-v1:${clientKey(request)}`) : null
  let locked = false
  if (persistentKey && env.CRM_DB) {
    try {
      await env.CRM_DB.prepare('DELETE FROM agent_access_attempts WHERE reset_at<=?').bind(Math.floor(now / 1000)).run()
      const current = await env.CRM_DB.prepare('SELECT count,reset_at FROM agent_access_attempts WHERE ip_key=?').bind(persistentKey).first<{ count: number; reset_at: number }>()
      locked = Boolean(current && current.reset_at > Math.floor(now / 1000) && current.count >= MAX_FAILURES)
    } catch (error) {
      if (missingTable(error, 'agent_access_attempts')) return schemaMissingResponse(request, env)
      return json(request, env, 503, { error: 'agent_access_rate_limit_unavailable', code_evaluated: false })
    }
  } else {
    const key = clientKey(request)
    const current = attempts.get(key)
    locked = Boolean(current && current.resetAt > now && current.count >= MAX_FAILURES)
  }
  if (locked) return json(request, env, 429, { error: '访问码尝试次数过多，请稍后再试。' })
  if (!constantTimeEqual(accessCode, secret)) {
    if (persistentKey && env.CRM_DB) {
      try {
        const current = Math.floor(now / 1000)
        const slot = await env.CRM_DB.prepare(`INSERT INTO agent_access_attempts(ip_key,count,reset_at) VALUES(?,1,?)
          ON CONFLICT(ip_key) DO UPDATE SET
            count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END,
            reset_at=CASE WHEN reset_at<=? THEN ? ELSE reset_at END
          WHERE reset_at<=? OR count<? RETURNING count`)
          .bind(persistentKey, current + WINDOW_MS / 1000, current, current, current + WINDOW_MS / 1000, current, MAX_FAILURES)
          .first<{ count: number }>()
        if (!slot) return json(request, env, 429, { error: '访问码尝试次数过多，请稍后再试。' })
      } catch (error) {
        if (missingTable(error, 'agent_access_attempts')) return schemaMissingResponse(request, env)
        return json(request, env, 503, { error: 'agent_access_rate_limit_unavailable', code_evaluated: true })
      }
    } else {
      const key = clientKey(request)
      const current = attempts.get(key)
      attempts.set(key, current && current.resetAt > now ? { count: current.count + 1, resetAt: current.resetAt } : { count: 1, resetAt: now + WINDOW_MS })
    }
    return json(request, env, 401, { error: '访问码不正确，请重新输入。', code_required: true })
  }
  if (persistentKey && env.CRM_DB) {
    try { await env.CRM_DB.prepare('DELETE FROM agent_access_attempts WHERE ip_key=?').bind(persistentKey).run() } catch (error) {
      if (missingTable(error, 'agent_access_attempts')) return schemaMissingResponse(request, env)
      return json(request, env, 503, { error: 'agent_access_rate_limit_unavailable', code_evaluated: true, code_accepted: true })
    }
  } else {
    attempts.delete(clientKey(request))
  }
  const value = await token(secret, now)
  const headers = new Headers({ 'set-cookie': `${COOKIE}=${value}; Max-Age=${SESSION_SECONDS}; Path=/; HttpOnly; Secure; SameSite=Strict` })
  return json(request, env, 200, { ok: true, message: '预览访问已开启。' }, headers)
}

export function rateLimit(context: PagesContext, limit = 20): Response | null {
  const key = clientKey(context.request)
  const now = Date.now()
  const current = rates.get(key)
  if (!current || current.resetAt <= now) {
    rates.set(key, { count: 1, resetAt: now + 60_000 })
    return null
  }
  if (current.count >= limit) return json(context.request, context.env, 429, { error: '请求过于频繁，请稍后再试。' })
  current.count += 1
  return null
}
