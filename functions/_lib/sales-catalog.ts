import type { Env } from '../types'
import { listIndustryTemplates, listPrivateJobs, type JobsPrincipal } from './private-jobs'

export type CatalogStatus = 'ready' | 'unbound' | 'schema_missing' | 'unavailable'

export type WorkbenchCatalog = {
  status: CatalogStatus
  jobs: Awaited<ReturnType<typeof listPrivateJobs>>
  templates: Awaited<ReturnType<typeof listIndustryTemplates>>
  templatesStatus: CatalogStatus
}

const workbenchReader: JobsPrincipal = { subject: 'verified-agent-session', permissions: ['jobs:read'] }

export function missingTable(error: unknown, table: string): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return new RegExp(`no such table:\\s*${table}\\b`, 'i').test(message)
}

export async function loadWorkbenchCatalog(env: Pick<Env, 'PRIVATE_JOBS'>): Promise<WorkbenchCatalog> {
  if (!env.PRIVATE_JOBS) return { status: 'unbound', jobs: [], templates: [], templatesStatus: 'unbound' }
  try {
    const jobs = await listPrivateJobs(env.PRIVATE_JOBS, workbenchReader)
    try {
      const templates = await listIndustryTemplates(env.PRIVATE_JOBS, workbenchReader)
      return { status: 'ready', jobs, templates, templatesStatus: 'ready' }
    } catch (error) {
      const templatesStatus: CatalogStatus = missingTable(error, 'industry_reference_templates') ? 'schema_missing' : 'unavailable'
      return { status: 'ready', jobs, templates: [], templatesStatus }
    }
  } catch (error) {
    const status: CatalogStatus = missingTable(error, 'private_jobs') ? 'schema_missing' : 'unavailable'
    return { status, jobs: [], templates: [], templatesStatus: status }
  }
}

const IMPORTED_RISK = '正式岗位资料未导入；当前不能确认项目匹配或项目售价'

export function annotateCatalog<T extends { sales_brain?: { risk_flags?: string[]; catalog_loaded?: boolean } }>(result: T, catalog: WorkbenchCatalog): T & {
  catalog_status: CatalogStatus
  catalog_job_count: number
  industry_templates_loaded: number
  industry_templates_status: CatalogStatus
} {
  const brain = result.sales_brain
  const risks = [...(brain?.risk_flags || [])].filter(item => item !== IMPORTED_RISK)
  let catalogLoaded = brain?.catalog_loaded === true
  if (catalog.status === 'ready' && catalog.jobs.length === 0) {
    risks.unshift('岗位库已连接，但当前没有可检索记录。')
    catalogLoaded = false
  } else if (catalog.status === 'unbound') {
    risks.unshift('Pages 未绑定 PRIVATE_JOBS，岗位库未加载；这不是库内零条匹配。')
    catalogLoaded = false
  } else if (catalog.status === 'schema_missing') {
    risks.unshift('PRIVATE_JOBS 已绑定，但 private_jobs 表不存在。请先执行 database/001_private_jobs.sql。')
    catalogLoaded = false
  } else if (catalog.status === 'unavailable') {
    risks.unshift('岗位库读取失败，本轮不能确认匹配或报价。')
    catalogLoaded = false
  }
  if (catalog.status === 'ready' && catalog.templatesStatus === 'schema_missing') {
    risks.push('行业参考表尚未建立（database/005_industry_reference.sql），岗位记录仍可检索。')
  }
  return {
    ...result,
    ...(brain ? { sales_brain: { ...brain, risk_flags: risks, catalog_loaded: catalogLoaded } } : {}),
    catalog_status: catalog.status,
    catalog_job_count: catalog.jobs.length,
    industry_templates_loaded: catalog.templates.length,
    industry_templates_status: catalog.templatesStatus,
  }
}
