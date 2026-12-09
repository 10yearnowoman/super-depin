import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'assessment', 'student-source', 'index.html')
const target = path.join(root, 'public', 'assessment', 'index.html')

await mkdir(path.dirname(target), { recursive: true })
await copyFile(source, target)
console.log('Synced original 104-question student page to /assessment.')
