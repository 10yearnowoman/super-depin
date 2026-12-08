// Read key ids already stored on the Preview assessment database.
// Prints counts and timestamps only. Never prints key ids, key material, iv, or data.

const DATABASE_ID = '4f97914f-60cb-4e48-bec7-a5776f9852b7'
const DATABASE_NAME = 'super-depin-assessment-preview'
const PROJECT = 'super-depin'
const SQL = "SELECT json_extract(record_cipher, '$.kid') AS key_id, submitted_at FROM assessment_submissions ORDER BY submitted_at DESC LIMIT 10"
const PRESERVE = ['CUSTOMER_DATA_KEYS', 'ASSESSMENT_ACCESS_CODE_SECRET', 'PREVIEW_ACCESS_CODE', 'DEEPSEEK_API_KEY']

const token = process.env.CLOUDFLARE_API_TOKEN || ''
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || ''
const hidden = new Set()

function scrub(value) {
  let text = String(value ?? '')
  if (token) text = text.split(token).join('[token]')
  if (accountId) text = text.split(accountId).join('[account]')
  for (const secret of hidden) if (secret) text = text.split(secret).join('[key]')
  text = text.replace(/Bearer\s+\S+/gi, 'Bearer [token]')
  text = text.replace(/[A-Za-z0-9+/=_-]{40,}/g, '[redacted]')
  return text
}

function emit(report) {
  const text = JSON.stringify(report, null, 2)
  if ((token && text.includes(token)) || (accountId && text.includes(accountId)) || [...hidden].some(secret => secret && text.includes(secret))) {
    console.error('refusing to print a credential')
    process.exit(1)
  }
  console.log(text)
}

async function cf(path, options = {}) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method: options.method || 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const raw = await response.text()
  let body = null
  try { body = JSON.parse(raw) } catch { body = null }
  return { status: response.status, body, raw }
}

function errorLine(call, result) {
  const first = result.body?.errors?.[0]
  return { call, http: result.status, code: first?.code ?? null, message: scrub(first?.message || (result.body ? '' : result.raw.slice(0, 120))) }
}

function keyBytes(material) {
  if (typeof material !== 'string' || !material) return 0
  try { return Buffer.from(material, 'base64').length } catch { return 0 }
}

if (!token || !accountId) {
  emit({ error: 'GitHub Actions secret is unset for this job' })
  process.exit(1)
}

const report = {
  database_name: DATABASE_NAME,
  database_is_historical_preview: true,
  query_http: null,
  row_count: 0,
  distinct_kid_count: 0,
  null_kid_count: 0,
  kids_consistent: false,
  submitted_at: [],
  customer_data_keys_value_present: false,
  kid_in_customer_data_keys: null,
  key_length_valid: null,
  can_prove: false,
  stop_reason: null,
  wrote: false,
  preserved_names: null,
  errors: [],
}

const queried = await cf(`/accounts/${accountId}/d1/database/${DATABASE_ID}/query`, { method: 'POST', body: { sql: SQL } })
report.query_http = queried.status
if (!(queried.status === 200 && queried.body?.success)) {
  report.errors.push(errorLine('d1_query', queried))
  report.stop_reason = 'query_failed'
  emit(report)
  process.exit(1)
}

const rows = queried.body.result?.[0]?.results || []
const kids = []
for (const row of rows) {
  report.submitted_at.push(row.submitted_at ?? null)
  if (row.key_id == null || row.key_id === '') report.null_kid_count += 1
  else {
    hidden.add(String(row.key_id))
    kids.push(String(row.key_id))
  }
}
report.row_count = rows.length
report.distinct_kid_count = new Set(kids).size
report.kids_consistent = report.row_count > 0 && report.null_kid_count === 0 && report.distinct_kid_count === 1
if (!report.kids_consistent) {
  report.stop_reason = report.row_count === 0 ? 'no_submissions' : (report.distinct_kid_count > 1 ? 'multiple_kids' : 'kid_missing')
  emit(report)
  process.exit(0)
}

const kid = kids[0]
const project = await cf(`/accounts/${accountId}/pages/projects/${PROJECT}`)
if (!(project.status === 200 && project.body?.success)) {
  report.errors.push(errorLine('pages_project', project))
  report.stop_reason = 'project_unreadable'
  emit(report)
  process.exit(0)
}
const preview = project.body.result?.deployment_configs?.preview || {}
const production = project.body.result?.deployment_configs?.production || {}
const productionCrm = production.d1_databases?.CRM_DB?.id || production.d1_databases?.CRM_DB?.database_id
if (productionCrm === DATABASE_ID) {
  report.stop_reason = 'database_is_production'
  emit(report)
  process.exit(1)
}
const current = preview.env_vars?.CUSTOMER_DATA_KEYS
const rawKeys = current?.value
report.customer_data_keys_value_present = typeof rawKeys === 'string' && rawKeys.length > 0
if (report.customer_data_keys_value_present) hidden.add(rawKeys)
let parsed = null
if (report.customer_data_keys_value_present) {
  try { parsed = JSON.parse(rawKeys) } catch { parsed = null }
}
if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
  const material = parsed[kid]
  report.kid_in_customer_data_keys = Object.prototype.hasOwnProperty.call(parsed, kid)
  report.key_length_valid = keyBytes(material) === 32
  report.can_prove = report.kid_in_customer_data_keys && report.key_length_valid
  if (!report.can_prove) {
    report.stop_reason = 'kid_not_a_valid_key'
    emit(report)
    process.exit(0)
  }
} else if (report.customer_data_keys_value_present) {
  report.stop_reason = 'customer_data_keys_unreadable'
  emit(report)
  process.exit(0)
}

const beforeNames = Object.keys(preview.env_vars || {}).sort()
const beforeProductionNames = Object.keys(production.env_vars || {}).sort()
report.partial_update = 'patch_sends_only_preview_key_id'
if (process.env.WRITE_PREVIEW_KEY_ID !== '1') {
  report.stop_reason = report.can_prove ? 'proven_not_written' : 'consistent_not_written'
  emit(report)
  process.exit(0)
}

const patched = await cf(`/accounts/${accountId}/pages/projects/${PROJECT}`, {
  method: 'PATCH',
  body: {
    deployment_configs: {
      preview: {
        env_vars: { CUSTOMER_ACTIVE_KEY_ID: { type: 'secret_text', value: kid } },
        ...(preview.wrangler_config_hash ? { wrangler_config_hash: preview.wrangler_config_hash } : {}),
      },
    },
  },
})
if (!(patched.status === 200 && patched.body?.success)) {
  report.errors.push(errorLine('patch_preview_key_id', patched))
  report.stop_reason = 'write_failed'
  emit(report)
  process.exit(1)
}
const after = await cf(`/accounts/${accountId}/pages/projects/${PROJECT}`)
const afterPreview = after.body?.result?.deployment_configs?.preview || {}
const afterNames = new Set(Object.keys(afterPreview.env_vars || {}))
report.preserved_names = Object.fromEntries(PRESERVE.map(name => [name, afterNames.has(name)]))
report.preserved_names.CUSTOMER_ACTIVE_KEY_ID = afterNames.has('CUSTOMER_ACTIVE_KEY_ID')
const afterCrm = afterPreview.d1_databases?.CRM_DB?.id || afterPreview.d1_databases?.CRM_DB?.database_id
report.preserved_names.CRM_DB = afterCrm === DATABASE_ID
const afterProduction = after.body?.result?.deployment_configs?.production || {}
const afterProductionNames = Object.keys(afterProduction.env_vars || {}).sort()
const afterPreviewNames = [...afterNames].filter(name => name !== 'CUSTOMER_ACTIVE_KEY_ID').sort()
const beforeWithoutNew = beforeNames.filter(name => name !== 'CUSTOMER_ACTIVE_KEY_ID').sort()
report.preserved_names.other_preview_names = JSON.stringify(afterPreviewNames) === JSON.stringify(beforeWithoutNew)
report.preserved_names.production_names = JSON.stringify(afterProductionNames) === JSON.stringify(beforeProductionNames)
const afterProductionCrm = afterProduction.d1_databases?.CRM_DB?.id || afterProduction.d1_databases?.CRM_DB?.database_id
report.preserved_names.production_crm_unchanged = afterProductionCrm === productionCrm
report.wrote = report.preserved_names.CUSTOMER_ACTIVE_KEY_ID === true && PRESERVE.every(name => report.preserved_names[name] === true) && report.preserved_names.CRM_DB === true && report.preserved_names.other_preview_names === true && report.preserved_names.production_names === true && report.preserved_names.production_crm_unchanged === true
report.stop_reason = report.wrote ? 'written' : 'write_did_not_preserve'
emit(report)
process.exit(report.wrote ? 0 : 1)
