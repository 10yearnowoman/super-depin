import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { filesFor } from '../runtime-knowledge-manifest.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const assessmentFiles = filesFor('career_script')

const blocked = /agent\/(?:knowledge|system|examples)\/|pricing|products\.md|_local_inputs|private-job/i

export async function loadAssessmentKnowledge() {
  if (assessmentFiles.some(file => blocked.test(file))) throw new Error('测评知识路径越界')
  const parts = []
  for (const file of assessmentFiles) {
    parts.push(`\n--- ${file} ---\n${await fs.readFile(path.join(root, file), 'utf8')}`)
  }
  const text = parts.join('\n')
  return { files: assessmentFiles, text }
}
