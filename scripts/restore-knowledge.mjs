// Restore only this agent's knowledge in the worktree. Shared sources have their own history.
import { execFileSync } from 'node:child_process'
import { agents, bundleFiles } from '../shared/runtime-knowledge-manifest.mjs'

const [name, revision] = process.argv.slice(2)
const entry = Object.entries(agents).find(([, agent]) => agent.name === name)
if (!entry || !revision) throw new Error('用法 npm run knowledge:restore -- student|product|career 提交号')
const [mode, agent] = entry
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}')
const manifest = 'knowledge-base/' + agent.name + '/manifest.mjs'
git('cat-file', '-e', commit + ':' + manifest)
const directories = name === 'career'
  ? ['knowledge-base/career/0[4-8]-*']
  : ['knowledge-base/' + name]
const external = bundleFiles(mode).filter(file => !file.startsWith('knowledge-base/' + name + '/'))
const scope = [...directories, ...external]
if (name === 'career') scope.push(manifest)
if (git('status', '--porcelain', '--', ...scope)) throw new Error('该组资料有未提交的改动，请先保存当前版本。')
git('restore', '--worktree', '--source=' + commit, '--', ...scope)
console.log('已将 ' + name + ' 知识原稿恢复到 ' + commit + '。运行 npm run build 后可查看版本和差异。')
