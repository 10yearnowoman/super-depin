// Local server configuration only. Never imported by the browser or Pages Functions.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env.local')
if (fs.existsSync(file)) {
  const values = parseEnv(fs.readFileSync(file, 'utf8'))
  for (const key of ['DEEPSEEK_API_KEY','DEEPSEEK_BASE_URL','DEEPSEEK_MODEL','PORT','LOCAL_AGENT_WEB_PORT','JOBS_LOCAL_ENABLED','CUSTOMER_LOCAL_DEMO_ENABLED','ASSESSMENT_API_ORIGIN','ASSESSMENT_INTERNAL_API_KEY','PREVIEW_ACCESS_CODE']) {
    if (process.env[key] === undefined && values[key] !== undefined) process.env[key] = values[key]
  }
}
