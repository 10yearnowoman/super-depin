import fs from 'node:fs/promises'
import path from 'node:path'
import { filesFor } from '../shared/runtime-knowledge-manifest.mjs'

const root = process.cwd()

const forbidden = ['INTERNAL_RESTRICTED_KNOWLEDGE.md', 'MIGRATION_REPORT.md', 'SECOND_STAGE_REVIEW.md', 'agent/knowledge/deprecated_facts.md']

export async function loadKnowledge(mode) {
  const files = filesFor(mode)
  if (files.some((file) => forbidden.some((blocked) => file.includes(blocked)) || file.includes('migration/'))) throw new Error('运行时知识白名单阻止了非公开文件')
  const unique = [...new Set(files)]
  const entries = await Promise.all(unique.map(async (file) => [file, await fs.readFile(path.join(root, file), 'utf8')]))
  return { files: unique, text: entries.map(([file, text]) => `\n--- ${file} ---\n${text}`).join('\n') }
}
