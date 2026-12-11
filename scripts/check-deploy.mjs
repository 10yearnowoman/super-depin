import { agents } from '../shared/runtime-knowledge-manifest.mjs'
import { readBundles } from './knowledge-source.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const targets = ['dist', 'functions']
const forbidden = [/DEEPSEEK_API_KEY\s*=[^\s#]/i, /authorization\s*:\s*['"`]Bearer\s*\$?\{?DEEPSEEK/i, /migration[\\/]raw/i, /INTERNAL_RESTRICTED_KNOWLEDGE/i, /供应商合同/, /真实学生简历/, /wxid_[A-Za-z0-9_-]+/]
const sensitiveFiles = ['.env', '.env.local', '.dev.vars']
const ignored = /(?:node_modules|\.git|__pycache__)/i
const textExtensions = new Set(['.js', '.mjs', '.ts', '.tsx', '.json', '.md', '.html', '.yaml', '.yml', '.toml', '.bat', '.txt'])

async function walk(target) {
  const absolute = path.join(root, target)
  try { const stat = await fs.stat(absolute); if (stat.isFile()) return [absolute] } catch { return [] }
  const entries = await fs.readdir(absolute, { withFileTypes: true })
  const result = []
  for (const entry of entries) {
    const relative = path.relative(root, path.join(absolute, entry.name))
    if (ignored.test(relative)) continue
    result.push(...(entry.isDirectory() ? await walk(relative) : [path.join(absolute, entry.name)]))
  }
  return result
}

const failures = []
for (const route of ['functions/api/delivery.ts', 'functions/api/health.ts', 'functions/api/generate.ts', 'functions/api/preview.ts', 'functions/api/assessment/submit.ts', 'functions/api/customer/[[path]].ts', 'functions/api/customer/assessment/resolve.ts']) {
  try { await fs.access(path.join(root, route)) } catch { failures.push(`缺少 Cloudflare Pages Function 路由：${route}`) }
}
for (const file of ['functions/_generated/build-meta.ts', 'database/003_assessment.sql', 'database/004_agent_access_attempts.sql', 'database/005_industry_reference.sql', 'database/006_assessment_delivery.sql', 'wrangler.toml', '.github/workflows/pages-ci.yml']) {
  try { await fs.access(path.join(root, file)) } catch { failures.push(`缺少可追溯部署文件：${file}`) }
}
try {
  const studentPage = await fs.readFile(path.join(root, 'dist', 'assessment', 'index.html'), 'utf8')
  if (!studentPage.includes('/api/assessment/submit') || !studentPage.includes('学生页面只显示访问码')) failures.push('缺少原104题学生问卷静态页面或提交回执行为')
} catch { failures.push('缺少 Cloudflare Pages 学生测评页面：dist/assessment/index.html') }
const { bundles } = await readBundles()
for (const [mode, agent] of Object.entries(agents)) {
  const filename = agent.name + '-knowledge.ts'
  try {
    const generated = await fs.readFile(path.join(root, 'functions', '_generated', filename), 'utf8')
    if (!generated.endsWith('export default ' + JSON.stringify(bundles[mode], null, 2) + ' as const\n')) {
      failures.push('知识库与当前原稿不一致 ' + filename)
    }
  } catch { failures.push('缺少知识库 ' + filename) }
}
for (const file of sensitiveFiles) {
  const absolute = path.join(root, file)
  try {
    await fs.access(absolute)
    let tracked = false
    try {
      execFileSync('git', ['ls-files', '--error-unmatch', '--', file], { cwd: root, stdio: 'ignore' })
      tracked = true
    } catch {}
    if (tracked) failures.push(`禁止提交敏感文件：${file}`)
    else {
      try { execFileSync('git', ['check-ignore', '--quiet', '--', file], { cwd: root, stdio: 'ignore' }) }
      catch { failures.push(`本地敏感配置未被Git忽略：${file}`) }
    }
  } catch {
    let tracked = false
    try {
      execFileSync('git', ['ls-files', '--error-unmatch', '--', file], { cwd: root, stdio: 'ignore' })
      tracked = true
    } catch {}
    if (tracked) failures.push(`禁止提交敏感文件：${file}`)
  }
}
for (const rootName of ['functions', 'shared', 'scripts']) {
  for (const file of await walk(rootName)) {
    if (!/\.(?:mjs|cjs|js|ts|tsx)$/.test(file)) continue
    const text = await fs.readFile(file, 'utf8')
    if (/\bwith\s*\{\s*type\s*:|\bassert\s*\{\s*type\s*:/.test(text)) failures.push(`Pages 打包器无法解析 import attributes：${path.relative(root, file)}`)
  }
}
try {
  const bankSource = JSON.parse(await fs.readFile(path.join(root, 'assessment', 'student-source', 'questions.server.json'), 'utf8'))
  const bankModule = await fs.readFile(path.join(root, 'shared', 'assessment', 'question-bank.mjs'), 'utf8')
  const expectedBank = `// Generated from assessment/student-source/questions.server.json by scripts/build-question-bank.mjs. Do not edit.\nexport default ${JSON.stringify(bankSource)}\n`
  if (bankModule !== expectedBank) failures.push('question-bank.mjs 与 questions.server.json 不一致，请运行 node scripts/build-question-bank.mjs')
} catch {
  failures.push('缺少由 questions.server.json 生成的 shared/assessment/question-bank.mjs')
}
for (const file of await walk('functions')) {
  if (!/\.(?:mjs|cjs|js|ts|tsx)$/.test(file)) continue
  const text = await fs.readFile(file, 'utf8')
  if (/from ['"]node:|require\(['"](?:fs|node:|process)|process\.env|fs\./.test(text)) failures.push(`Functions 使用了 Node 专属运行时 API：${path.relative(root, file)}`)
}
for (const target of targets) {
  for (const file of await walk(target)) {
    if (/\.(?:sqlite|sqlite-wal|sqlite-shm|db|pem|p12)$|(?:^|[\\/])key\.json$/i.test(file)) failures.push(`公开产物含私有数据库或密钥文件：${path.relative(root,file)}`)
    if (!textExtensions.has(path.extname(file).toLowerCase())) continue
    const text = await fs.readFile(file, 'utf8')
    if (forbidden.some((pattern) => pattern.test(text))) failures.push(`发现禁止内容：${path.relative(root, file)}`)
  }
}
if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log('deploy safety check passed')
