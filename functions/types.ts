export interface Env {
  CRM_DB?: import('../shared/crm/store.mjs').CrmDatabase
  CUSTOMER_DATA_KEYS?: string
  CUSTOMER_ACTIVE_KEY_ID?: string
  CUSTOMER_RETENTION_DAYS?: string
  WECOM_CORP_ID?: string
  WECOM_AGENT_ID?: string
  WECOM_APP_SECRET?: string
  WECOM_CONTACT_SECRET?: string
  WECOM_SIDEBAR_ORIGIN?: string
  WECOM_IDENTITY_SCOPE?: string
  ASSESSMENT_API_ORIGIN?: string
  ASSESSMENT_INTERNAL_API_KEY?: string
  ASSESSMENT_ACCESS_CODE_SECRET?: string

  // Optional future private D1 binding; no HTTP reader until trusted staff authentication is implemented.
  PRIVATE_JOBS?: import('./_lib/private-jobs').PrivateJobsDatabase
  APP_ORIGIN?: string
  ALLOWED_ORIGIN?: string
  PREVIEW_ACCESS_CODE?: string
  PREVIEW_PROTECTION_DISABLED?: string
  DEEPSEEK_API_KEY?: string
  DEEPSEEK_BASE_URL?: string
  DEEPSEEK_MODEL?: string
  BUILD_VERSION?: string
  ENVIRONMENT?: string
}

export interface PagesContext<E = Env> {
  request: Request
  env: E
  params: Record<string, string | string[]>
  next: () => Promise<Response>
  waitUntil: (promise: Promise<unknown>) => void
  functionPath?: string
}

export type PagesFunction<E = Env> = (context: PagesContext<E>) => Response | Promise<Response>
