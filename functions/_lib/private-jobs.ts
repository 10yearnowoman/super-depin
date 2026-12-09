import { searchJobs, type Job, type Match } from '../../shared/sales.mjs'
// Server-side catalog adapter. There is no public jobs HTTP route.
// Callers must already have verified the agent session, then pass a server principal.
export interface PrivateJobsDatabase {
 prepare(sql: string): { bind(...values: unknown[]): { all<T>(): Promise<{results:T[]}> } }
}
export interface JobsPrincipal { subject: string; permissions: readonly string[] }
function assertJobsReader(principal: JobsPrincipal): void {
 if (!principal.subject || !principal.permissions.includes('jobs:read')) throw new Error('岗位读取权限不足')
}

export async function listPrivateJobs(db: PrivateJobsDatabase, principal: JobsPrincipal): Promise<Job[]> {
 assertJobsReader(principal)
 const rows=await db.prepare('SELECT payload_json FROM private_jobs').bind().all<{payload_json:string}>()
 return rows.results.map(row=>JSON.parse(row.payload_json) as Job)
}

export async function listIndustryTemplates(db: PrivateJobsDatabase, principal: JobsPrincipal): Promise<Array<{role:string;duties:string[];skills:string[];evidence_type:string}>> {
 assertJobsReader(principal)
 const rows=await db.prepare('SELECT payload_json FROM industry_reference_templates').bind().all<{payload_json:string}>()
 return rows.results.flatMap(row => {
  const item=JSON.parse(row.payload_json) as {role?:string;duties?:string[];skills?:string[];evidence_type?:string}
  if (item?.evidence_type !== 'industry_reference' || !item.role || !Array.isArray(item.duties) || !Array.isArray(item.skills)) return []
  return [{ role: item.role, duties: item.duties, skills: item.skills, evidence_type: 'industry_reference' as const }]
 })
}

export async function queryPrivateJobs(db: PrivateJobsDatabase, principal: JobsPrincipal, query: Record<string,unknown>): Promise<Match[]> {
 assertJobsReader(principal)
 // Identity must come from a verified server-side authenticator, never request JSON.
 const view=query.view ?? 'all'
 if (!['all','media'].includes(String(view))) throw new Error('岗位视图无效')
 const rows=await db.prepare('SELECT payload_json FROM private_jobs WHERE (? = ? OR pool = ?)').bind(view,'all',view).all<{payload_json:string}>()
 return searchJobs(rows.results.map(row=>JSON.parse(row.payload_json) as Job),query)
}
