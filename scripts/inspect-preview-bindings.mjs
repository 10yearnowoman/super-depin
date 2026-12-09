// Read-only Cloudflare check for the Preview environment.
// Prints binding names, D1 ids, and table names. Never prints tokens or secret values.

const HISTORICAL_PREVIEW_D1 = '4f97914f-60cb-4e48-bec7-a5776f9852b7'
const PROJECT = 'super-depin'
const REQUIRED_TABLES = [
  'assessment_submissions',
  'assessment_access_audit',
  'assessment_submit_limits',
  'assessment_resolve_limits',
  'agent_access_attempts',
]

const token = process.env.CLOUDFLARE_API_TOKEN || ''
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || ''

function scrub(value) {
  let text = String(value ?? '')
  if (token) text = text.split(token).join('[token]')
  if (accountId) text = text.split(accountId).join('[account]')
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [token]')
  text = text.replace(/[A-Za-z0-9_\-]{40,}/g, '[redacted]')
  return text
}

function emit(report) {
  const text = JSON.stringify(report, null, 2)
  if ((token && text.includes(token)) || (accountId && text.includes(accountId))) {
    console.error('refusing to print a credential')
    process.exit(1)
  }
  console.log(text)
}

async function cf(path, options = {}) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const raw = await response.text()
  let body = null
  try { body = JSON.parse(raw) } catch { body = null }
  return { status: response.status, body, raw }
}

function errorLine(call, result) {
  const first = result.body?.errors?.[0]
  return {
    call,
    http: result.status,
    code: first?.code ?? null,
    message: scrub(first?.message || (result.body ? '' : result.raw.slice(0, 180))),
  }
}

function d1Bindings(config) {
  const value = config?.d1_databases
  if (Array.isArray(value)) {
    return value.map(item => ({ binding: item?.binding || null, id: item?.id || item?.database_id || null }))
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).map(([binding, item]) => ({ binding, id: item?.id || item?.database_id || null }))
  }
  return []
}

function envNames(config) {
  const value = config?.env_vars || {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(value).map(([name, item]) => ({ name, type: item?.type || 'unknown' }))
}

if (!token || !accountId) {
  emit({
    token_configured: Boolean(token),
    account_configured: Boolean(accountId),
    error: 'GitHub Actions secret is unset for this job',
  })
  process.exit(1)
}

const report = {
  token_verify: null,
  permission_names: [],
  pages_project_http: null,
  preview_config_keys: [],
  production_config_keys: [],
  preview_d1: [],
  production_d1_present: false,
  historical_id: HISTORICAL_PREVIEW_D1,
  historical_is_current_preview_crm_db: false,
  production_uses_historical_id: false,
  historical_database_http: null,
  historical_database_name: null,
  preview_env_names: [],
  required_present: {},
  preview_access_code_present: false,
  tables_http: null,
  tables: [],
  missing_tables: [],
  migration_permission: null,
  errors: [],
}

const verified = await cf('/user/tokens/verify')
report.token_verify = verified.status === 200 && verified.body?.success ? (verified.body.result?.status || 'active') : 'user_verify_rejected'
if (report.token_verify === 'failed') report.errors.push(errorLine('token_verify', verified))
const tokenId = verified.body?.result?.id
if (tokenId && /^[a-f0-9]+$/i.test(tokenId)) {
  const details = await cf(`/user/tokens/${tokenId}`)
  if (details.status === 200 && details.body?.success) {
    const policies = details.body.result?.policies || []
    report.permission_names = [...new Set(policies.flatMap(policy => (policy.permission_groups || []).map(group => group.name)).filter(Boolean))].sort()
  } else {
    report.errors.push(errorLine('token_permissions', details))
  }
}

const project = await cf(`/accounts/${accountId}/pages/projects/${PROJECT}`)
report.pages_project_http = project.status
if (!(project.status === 200 && project.body?.success)) {
  report.errors.push(errorLine('pages_project', project))
  emit(report)
  process.exit(report.token_verify === 'active' ? 0 : 1)
}

const preview = project.body.result?.deployment_configs?.preview || {}
const production = project.body.result?.deployment_configs?.production || {}
report.preview_config_keys = Object.keys(preview).sort()
report.production_config_keys = Object.keys(production).sort()
report.preview_d1 = d1Bindings(preview)
report.production_d1_present = d1Bindings(production).some(item => item.binding === 'CRM_DB' && item.id)
report.production_env_names = envNames(production).sort((a, b) => a.name.localeCompare(b.name))
report.production_crm_db_name = null
const previewCrm = report.preview_d1.find(item => item.binding === 'CRM_DB')
const productionCrm = d1Bindings(production).find(item => item.binding === 'CRM_DB')
report.historical_is_current_preview_crm_db = previewCrm?.id === HISTORICAL_PREVIEW_D1
report.production_uses_historical_id = productionCrm?.id === HISTORICAL_PREVIEW_D1
report.preview_env_names = envNames(preview).sort((a, b) => a.name.localeCompare(b.name))
const names = new Set(report.preview_env_names.map(item => item.name))
report.required_present = {
  CRM_DB: Boolean(previewCrm?.id),
  CUSTOMER_DATA_KEYS: names.has('CUSTOMER_DATA_KEYS'),
  CUSTOMER_ACTIVE_KEY_ID: names.has('CUSTOMER_ACTIVE_KEY_ID'),
  ASSESSMENT_ACCESS_CODE_SECRET: names.has('ASSESSMENT_ACCESS_CODE_SECRET'),
}
report.preview_access_code_present = names.has('PREVIEW_ACCESS_CODE')

const database = await cf(`/accounts/${accountId}/d1/database/${HISTORICAL_PREVIEW_D1}`)
report.historical_database_http = database.status
if (database.status === 200 && database.body?.success) {
  report.historical_database_name = database.body.result?.name || null
} else {
  report.errors.push(errorLine('d1_database', database))
}
if (productionCrm?.id && productionCrm.id !== HISTORICAL_PREVIEW_D1) {
  const productionDatabase = await cf(`/accounts/${accountId}/d1/database/${productionCrm.id}`)
  if (productionDatabase.status === 200 && productionDatabase.body?.success) {
    report.production_crm_db_name = productionDatabase.body.result?.name || null
  } else {
    report.errors.push(errorLine('production_d1_database', productionDatabase))
  }
}

if (report.historical_database_http === 200 && !report.production_uses_historical_id) {
  const queried = await cf(`/accounts/${accountId}/d1/database/${HISTORICAL_PREVIEW_D1}/query`, {
    method: 'POST',
    body: { sql: "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name" },
  })
  report.tables_http = queried.status
  if (queried.status === 200 && queried.body?.success) {
    const rows = queried.body.result?.[0]?.results || queried.body.result?.results || []
    report.tables = rows.map(row => row.name).filter(name => name && !name.startsWith('sqlite_') && !name.startsWith('_cf_')).sort()
    report.missing_tables = REQUIRED_TABLES.filter(name => !report.tables.includes(name))
    report.migration_permission = 'read'
  } else {
    report.migration_permission = queried.status === 403 || queried.status === 401 ? 'denied' : 'unknown'
    report.errors.push(errorLine('d1_query', queried))
  }
} else {
  report.migration_permission = 'not_queried'
}

if (report.pages_project_http === 200 && report.token_verify !== 'active') {
  report.token_verify = 'account_api_accepted'
}
emit(report)
process.exit(report.pages_project_http === 200 && report.historical_database_http === 200 ? 0 : 1)
