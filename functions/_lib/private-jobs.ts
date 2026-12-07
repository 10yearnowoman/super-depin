import { searchJobs, type Job, type Match } from '../../shared/sales.mjs'
// Internal adapter only: no HTTP route, binding or resource creation in this iteration.
export interface PrivateJobsDatabase {
 prepare(sql: string): { bind(...values: unknown[]): { all<T>(): Promise<{results:T[]}> } }
}
export interface JobsPrincipal { subject: string; permissions: readonly string[] }
export async function queryPrivateJobs(db: PrivateJobsDatabase, principal: JobsPrincipal, query: Record<string,unknown>): Promise<Match[]> {
 if (!principal.subject || !principal.permissions.includes('jobs:read')) throw new Error('岗位读取权限不足')
 // Identity must come from a verified server-side authenticator, never request JSON.
 const view=query.view ?? 'all'
 if (!['all','media'].includes(String(view))) throw new Error('岗位视图无效')
 const rows=await db.prepare('SELECT payload_json FROM private_jobs WHERE (? = ? OR pool = ?)').bind(view,'all',view).all<{payload_json:string}>()
 return searchJobs(rows.results.map(row=>JSON.parse(row.payload_json) as Job),query)
}
