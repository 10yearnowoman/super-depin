import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = path.join(root, 'assessment', 'student-source', 'questions.server.json')
const targetPath = path.join(root, 'shared', 'assessment', 'question-bank.mjs')
const source = await fs.readFile(sourcePath, 'utf8')
const bank = JSON.parse(source)
if (!Array.isArray(bank.questions) || bank.questions.length !== 104 || new Set(bank.questions.map(question => question.id)).size !== 104) {
  throw new Error('questions.server.json must remain the only 104-question source')
}
const generated = `// Generated from assessment/student-source/questions.server.json by scripts/build-question-bank.mjs. Do not edit.\nexport default ${JSON.stringify(bank)}\n`
await fs.writeFile(targetPath, generated)
console.log('question bank module generated from questions.server.json')
