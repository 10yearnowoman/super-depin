import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sqliteD1 } from '../server/sqlite-d1.mjs'
import { onRequest as generate } from '../functions/api/generate.ts'
import { onRequest as preview } from '../functions/api/preview.ts'

const context = (request, contextEnv) => ({
  request,
  env: contextEnv,
  params: {},
  next: async () => new Response('next'),
  waitUntil: () => undefined,
})

const salesForm = { studentMessage: '我还没有想好方向。', product: '尚未确定' }
const fictionalJob = {
  id: 'fictional-1', pool: 'all', company: '虚构公司', title: '虚构岗位', industry: '测试', project: '虚构项目',
  source: 'unit-test', category: '实习', mode: '线下', majors: [], grades: [], locations: [], duration_months: null,
  status: '待核验', requirements_verified: false,
}

describe('Pages workbench with an isolated database', () => {
  it('reports a missing access-limit table before comparing the code', async () => {
    const db = sqliteD1(':memory:')
    try {
      const protectedEnv = { PREVIEW_ACCESS_CODE: 'letmein', CRM_DB: db }
      for (const accessCode of ['wrong', 'letmein']) {
        const response = await preview(context(new Request('https://example.com/api/preview', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ access_code: accessCode }),
        }), protectedEnv))
        expect(response.status).toBe(503)
        expect(response.headers.get('set-cookie')).toBeNull()
        expect(await response.json()).toEqual({
          error: 'agent_access_rate_limit_schema_missing',
          migration: 'database/004_agent_access_attempts.sql',
          code_evaluated: false,
        })
      }
    } finally {
      db.close()
    }
  })

  it('keeps exact access-code checks once migration 004 exists', async () => {
    const schema = fs.readFileSync(new URL('../database/004_agent_access_attempts.sql', import.meta.url), 'utf8')
    const db = sqliteD1(':memory:', schema)
    try {
      const protectedEnv = { PREVIEW_ACCESS_CODE: 'letmein', CRM_DB: db }
      const wrong = await preview(context(new Request('https://example.com/api/preview', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ access_code: 'wrong' }),
      }), protectedEnv))
      expect(wrong.status).toBe(401)
      expect(wrong.headers.get('set-cookie')).toBeNull()
      const right = await preview(context(new Request('https://example.com/api/preview', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ access_code: 'letmein' }),
      }), protectedEnv))
      expect(right.status).toBe(200)
      expect(right.headers.get('set-cookie')).toContain('preview_session=')
    } finally {
      db.close()
    }
  })

  it('loads a fictional private job only through the server binding', async () => {
    const schema = fs.readFileSync(new URL('../database/001_private_jobs.sql', import.meta.url), 'utf8')
    const db = sqliteD1(':memory:', schema)
    try {
      db.raw.prepare('INSERT INTO private_jobs(id,pool,company,title,industry,project,source_record_id,source,payload_json) VALUES(?,?,?,?,?,?,?,?,?)')
        .run('fictional-1', 'all', '虚构公司', '虚构岗位', '测试', '虚构项目', 'fictional-source', 'unit-test', JSON.stringify(fictionalJob))
      const response = await generate(context(new Request('https://example.com/api/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'student_reply', action: 'reanalyze', form: salesForm }),
      }), { PREVIEW_PROTECTION_DISABLED: 'true', PRIVATE_JOBS: db }))
      const payload = await response.json()
      expect(response.status).toBe(200)
      expect(payload.catalog_status).toBe('ready')
      expect(payload.catalog_job_count).toBe(1)
      expect(payload.sales_brain.catalog_loaded).toBe(true)
      expect(payload.sales_brain.risk_flags.join(' ')).not.toContain('未导入')
      expect(payload.model_call_made).toBe(false)
    } finally {
      db.close()
    }
  })

  it('names a missing private jobs table instead of reporting zero matches', async () => {
    const db = sqliteD1(':memory:')
    try {
      const response = await generate(context(new Request('https://example.com/api/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'student_reply', action: 'reanalyze', form: salesForm }),
      }), { PREVIEW_PROTECTION_DISABLED: 'true', PRIVATE_JOBS: db }))
      const payload = await response.json()
      expect(payload.catalog_status).toBe('schema_missing')
      expect(payload.sales_brain.risk_flags.join(' ')).toContain('001_private_jobs.sql')
    } finally {
      db.close()
    }
  })
})
