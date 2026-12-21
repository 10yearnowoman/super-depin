// Read-only check before a Production publish.
// Prints the current Production deployment id and the Production D1 id.
// Does not print secret values, the API token, or the account id.

const PREVIEW_D1 = '4f97914f-60cb-4e48-bec7-a5776f9852b7'
const PRODUCTION_D1_NAME = 'super-depin-assessment-production'
const PROJECT = 'super-depin'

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

async function cf(path) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const raw = await response.text()
  let body = null
  try { body = JSON.parse(raw) } catch { body = null }
  return { status: response.status, body, raw }
}

function errorLine(call, result) {
  const first = result.body?.errors?.[0]
  return { call, http: result.status, code: first?.code ?? null, message: scrub(first?.message || result.raw.slice(0, 180)) }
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
  return Object.entries(value).map(([name, item]) => ({ name, type: item?.type || 'unknown' })).sort((a, b) => a.name.localeCompare(b.name))
}

function parseWrangler(text) {
  const sections = { top: [], preview: [], production: [] }
  let section = 'top'
  let current = null
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.startsWith('[[env.preview.')) section = 'preview'
    else if (trimmed.startsWith('[[env.production.')) section = 'production'
    else if (trimmed.startsWith('[[')) section = 'top'
    else if (trimmed === '[env.preview]' || trimmed.startsWith('[env.preview.')) section = 'preview'
    else if (trimmed === '[env.production]' || trimmed.startsWith('[env.production.')) section = 'production'
    else if (trimmed.startsWith('[') && !trimmed.startsWith('[env.')) section = 'top'
    const binding = trimmed.match(/^binding\s*=\s*"([^"]*)"$/)
    const databaseName = trimmed.match(/^database_name\s*=\s*"([^"]*)"$/)
    const databaseId = trimmed.match(/^database_id\s*=\s*"([^"]*)"$/)
    if (binding) {
      current = { binding: binding[1], database_name: null, database_id: null }
      sections[section].push(current)
    } else if (current && databaseName) current.database_name = databaseName[1]
    else if (current && databaseId) current.database_id = databaseId[1]
  }
  return sections
}

if (!token || !accountId) {
  emit({ token_configured: Boolean(token), account_configured: Boolean(accountId), error: 'GitHub Actions secret is unset for this job' })
  process.exit(1)
}

const report = { errors: [], require_match: process.env.REQUIRE_WRANGLER_MATCH === '1' }
const project = await cf(`/accounts/${accountId}/pages/projects/${PROJECT}`)
report.pages_project_http = project.status
if (!(project.status === 200 && project.body?.success)) {
  report.errors.push(errorLine('pages_project', project))
  emit(report)
  process.exit(1)
}

const result = project.body.result || {}
const production = result.deployment_configs?.production || {}
const preview = result.deployment_configs?.preview || {}
const productionCrm = d1Bindings(production).find(item => item.binding === 'CRM_DB')
report.production_branch = result.production_branch || null
report.subdomain = result.subdomain || null
report.production_d1_present = Boolean(productionCrm?.id)
report.production_uses_preview_database = productionCrm?.id === PREVIEW_D1
report.production_env_names = envNames(production)
report.preview_crm_is_historical = d1Bindings(preview).find(item => item.binding === 'CRM_DB')?.id === PREVIEW_D1

if (!productionCrm?.id || report.production_uses_preview_database) {
  report.stop_reason = report.production_uses_preview_database ? 'production_uses_preview_database' : 'production_database_missing'
  emit(report)
  process.exit(1)
}

const database = await cf(`/accounts/${accountId}/d1/database/${productionCrm.id}`)
report.database_http = database.status
const databaseName = database.body?.result?.name || null
report.production_database_name = databaseName
report.production_database_id = productionCrm.id
if (!(database.status === 200 && database.body?.success) || databaseName !== PRODUCTION_D1_NAME) {
  report.stop_reason = 'production_database_name_mismatch'
  report.errors.push(errorLine('production_d1_database', database))
  emit(report)
  process.exit(1)
}

const deployments = await cf(`/accounts/${accountId}/pages/projects/${PROJECT}/deployments`)
report.deployments_http = deployments.status
const deploymentRows = Array.isArray(deployments.body?.result) ? deployments.body.result : []
const productionDeployments = deploymentRows.filter(item => item?.environment === 'production' && item?.latest_stage?.status === 'success')
const current = productionDeployments[0] || null
report.production_deployment_id = current?.id || null
report.production_deployment_url = current?.url || null
report.production_deployment_commit = current?.deployment_trigger?.metadata?.commit_hash || null
if (!report.production_deployment_id) {
  report.stop_reason = 'production_deployment_missing'
  report.errors.push(errorLine('production_deployments', deployments))
  emit(report)
  process.exit(1)
}

const wranglerText = await (await import('node:fs/promises')).readFile(new URL('../wrangler.toml', import.meta.url), 'utf8')
const wrangler = parseWrangler(wranglerText)
const wranglerProduction = wrangler.production.find(item => item.binding === 'CRM_DB') || null
const wranglerPreview = wrangler.preview.find(item => item.binding === 'CRM_DB') || null
report.wrangler_top_level_d1_count = wrangler.top.length
report.wrangler_preview_database_id = wranglerPreview?.database_id || null
report.wrangler_production_database_id = wranglerProduction?.database_id || null
report.wrangler_production_database_name = wranglerProduction?.database_name || null
report.wrangler_matches_live = wrangler.top.length === 0
  && wranglerPreview?.database_id === PREVIEW_D1
  && wranglerPreview?.database_name === 'super-depin-assessment-preview'
  && wranglerProduction?.database_id === report.production_database_id
  && wranglerProduction?.database_name === PRODUCTION_D1_NAME
  && report.production_database_id !== PREVIEW_D1

if (report.require_match && !report.wrangler_matches_live) {
  report.stop_reason = 'wrangler_does_not_keep_production_database'
  emit(report)
  process.exit(1)
}

report.stop_reason = report.wrangler_matches_live ? 'production_database_confirmed' : 'live_production_database_ready'
emit(report)
process.exit(0)
