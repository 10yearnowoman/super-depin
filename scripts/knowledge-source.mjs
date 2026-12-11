import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { agents, bundleFiles } from '../shared/runtime-knowledge-manifest.mjs'

const root = new URL('../', import.meta.url)
const forbidden = [/migration[\\/]/i, /INTERNAL_RESTRICTED_KNOWLEDGE/i, /MIGRATION_REPORT/i, /SECOND_STAGE_REVIEW/i, /deprecated_facts/i, /DeepSeek API Key/i, /DEEPSEEK_API_KEY\s*=[^\s#]/i]
const pii = [/(?<!\d)1[3-9]\d{9}(?!\d)/, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, /wxid_[A-Za-z0-9_-]+/]

export async function readDocuments(files) {
  const entries = await Promise.all(files.map(async file => {
    if (!/^(agent\/(system|knowledge|examples)|knowledge-base\/(student|product|career|assessment))\/[\w/-]+\.md$/.test(file)) {
      throw new Error('运行时知识路径非法 ' + file)
    }
    const text = await fs.readFile(new URL(file, root), 'utf8')
    if (forbidden.some(pattern => pattern.test(file) || pattern.test(text)) || pii.some(pattern => pattern.test(text))) {
      throw new Error('运行时知识包含禁止内容 ' + file)
    }
    return [file, text]
  }))
  return Object.fromEntries(entries)
}

const sharedSources = [
  'shared/career-knowledge/majors.mjs',
  'shared/career-knowledge/fields.mjs',
  'knowledge-base/career/01-majors/catalog.mjs',
  'knowledge-base/career/02-industries/sectors.mjs',
  'knowledge-base/career/03-roles/match.mjs',
]

async function fingerprint(paths, documents = {}) {
  const hash = createHash('sha256')
  for (const file of paths) {
    const source = await fs.readFile(new URL(file, root))
    hash.update(file).update('\0').update(source).update('\0')
  }
  return hash.update(JSON.stringify(documents)).digest('hex').slice(0, 12)
}

export async function readBundles() {
  const bundles = {}
  for (const [mode, agent] of Object.entries(agents)) {
    const documents = await readDocuments(bundleFiles(mode))
    const hash = await fingerprint(['knowledge-base/' + agent.name + '/manifest.mjs', ...(agent.sources || [])], documents)
    bundles[mode] = {mode, version: agent.version + '+' + hash, documents}
  }
  const versions = Object.fromEntries(Object.entries(bundles).map(([mode, bundle]) => [mode, bundle.version]))
  versions.shared = await fingerprint(sharedSources)
  return {bundles, versions}
}
