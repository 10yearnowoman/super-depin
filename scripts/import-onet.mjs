import fs from 'node:fs/promises'
import path from 'node:path'
import readline from 'node:readline'
import { createReadStream } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = process.env.ONET_DIR || '/tmp/onet31/text/db_31_0_text'
const interestLetter = { '1': 'R', '2': 'I', '3': 'A', '4': 'S', '5': 'E', '6': 'C' }

async function rows(name, onRow) {
  const rl = readline.createInterface({ input: createReadStream(path.join(sourceDir, name)), crlfDelay: Infinity })
  let header = null
  let count = 0
  for await (const line of rl) {
    if (!header) {
      header = line.split('\t')
      continue
    }
    if (!line) continue
    const parts = line.split('\t')
    const row = {}
    header.forEach((key, index) => { row[key] = parts[index] ?? '' })
    count += 1
    onRow(row)
  }
  return count
}

function clip(value, max) {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function ensure(map, code) {
  if (!map.has(code)) map.set(code, [])
  return map.get(code)
}

function topNames(entries, limit, score) {
  return entries
    .filter(entry => Number.isFinite(entry.score))
    .sort((left, right) => right.score - left.score || left.name.localeCompare(right.name))
    .filter((entry, index, list) => list.findIndex(item => item.name === entry.name) === index)
    .slice(0, limit)
    .map(entry => entry.name)
}

const occupations = new Map()
const occupationCount = await rows('Occupation Data.txt', row => {
  occupations.set(row['O*NET-SOC Code'], {
    title: row.Title,
    description: clip(row.Description, 180),
  })
})
if (occupations.size !== 1016) throw new Error(`Occupation Data 应为 1016 条，实际 ${occupations.size}`)

const checklist = new Set()
for (const file of await fs.readdir(path.join(root, 'knowledge-base/shared/05-occupations'))) {
  if (!/^onet-us-\d+\.tsv$/.test(file)) continue
  const text = await fs.readFile(path.join(root, 'knowledge-base/shared/05-occupations', file), 'utf8')
  for (const line of text.split('\n').slice(1)) {
    const code = line.split('\t')[0]?.trim()
    if (code) checklist.add(code)
  }
}
if (checklist.size !== 1016) throw new Error(`现有职业代码清单应为 1016，实际 ${checklist.size}`)
for (const code of checklist) {
  if (!occupations.has(code)) throw new Error(`官方 Occupation Data 缺少已有代码 ${code}`)
}
for (const code of occupations.keys()) {
  if (!checklist.has(code)) throw new Error(`官方 Occupation Data 出现清单外代码 ${code}`)
}

const tasks = new Map()
const taskCount = await rows('Task Statements.txt', row => {
  if (!occupations.has(row['O*NET-SOC Code'])) return
  ensure(tasks, row['O*NET-SOC Code']).push({
    id: Number(row['Task ID']),
    text: clip(row.Task, 140),
    core: row['Task Type'] === 'Core',
  })
})

function rated(file, scale, into) {
  return rows(file, row => {
    if (row['Scale ID'] !== scale || row['Recommend Suppress'] === 'Y' || row['Not Relevant'] === 'Y') return
    if (!occupations.has(row['O*NET-SOC Code'])) return
    ensure(into, row['O*NET-SOC Code']).push({ name: row['Element Name'], score: Number(row['Data Value']) })
  })
}

const essential = new Map()
const transferable = new Map()
const knowledge = new Map()
const abilities = new Map()
const activities = new Map()
const context = new Map()
const styles = new Map()
const essentialCount = await rated('Essential Skills.txt', 'IM', essential)
const transferableCount = await rated('Transferable Skills.txt', 'IM', transferable)
const knowledgeCount = await rated('Knowledge.txt', 'IM', knowledge)
const abilityCount = await rated('Abilities.txt', 'IM', abilities)
const activityCount = await rated('Work Activities.txt', 'IM', activities)
const contextCount = await rows('Work Context.txt', row => {
  if (row['Scale ID'] !== 'CX' || row['Recommend Suppress'] === 'Y') return
  if (!occupations.has(row['O*NET-SOC Code'])) return
  ensure(context, row['O*NET-SOC Code']).push({ name: row['Element Name'], score: Number(row['Data Value']) })
})
const styleCount = await rows('Work Styles.txt', row => {
  if (row['Scale ID'] !== 'DR') return
  if (!occupations.has(row['O*NET-SOC Code'])) return
  const rank = Number(row['Data Value'])
  ensure(styles, row['O*NET-SOC Code']).push({ name: row['Element Name'], score: Number.isFinite(rank) && rank > 0 ? -rank : -999 })
})
const software = new Map()
const softwareCount = await rows('Software Skills.txt', row => {
  if (!occupations.has(row['O*NET-SOC Code'])) return
  const list = ensure(software, row['O*NET-SOC Code'])
  if (list.length < 4 && !list.includes(row['Workplace Example'])) list.push(row['Workplace Example'])
})

const zones = new Map()
const zoneCount = await rows('Job Zones.txt', row => {
  if (!occupations.has(row['O*NET-SOC Code'])) return
  zones.set(row['O*NET-SOC Code'], row['Job Zone'])
})
const zoneNames = new Map()
const zoneRefCount = await rows('Job Zone Reference.txt', row => {
  zoneNames.set(row['Job Zone'], row.Name)
})

const interests = new Map()
const interestCount = await rows('Career Interest Types.txt', row => {
  if (row['Scale ID'] !== 'IH' || !occupations.has(row['O*NET-SOC Code'])) return
  const letter = interestLetter[String(Number(row['Data Value']))] || ''
  if (!letter) return
  const order = row['Element ID'].endsWith('.g') ? 0 : row['Element ID'].endsWith('.h') ? 1 : 2
  ensure(interests, row['O*NET-SOC Code']).push({ order, letter })
})

const related = new Map()
const relatedCount = await rows('Related Occupations.txt', row => {
  if (!occupations.has(row['O*NET-SOC Code']) || !occupations.has(row['Related O*NET-SOC Code'])) return
  ensure(related, row['O*NET-SOC Code']).push({
    index: Number(row.Index),
    code: row['Related O*NET-SOC Code'],
    title: occupations.get(row['Related O*NET-SOC Code']).title,
  })
})

const cards = [...occupations.entries()].sort((left, right) => left[0].localeCompare(right[0])).map(([code, item]) => {
  const taskRows = (tasks.get(code) || []).sort((left, right) => left.id - right.id)
  const selectedTasks = [...taskRows.filter(task => task.core), ...taskRows.filter(task => !task.core)].slice(0, 4).map(task => task.text)
  const skillNames = [...topNames(essential.get(code) || [], 4), ...topNames(transferable.get(code) || [], 4)]
  const highPoints = (interests.get(code) || []).sort((left, right) => left.order - right.order).map(item => item.letter).join('')
  const zone = zones.get(code) || ''
  return [
    code,
    item.title,
    item.description,
    selectedTasks,
    [...new Set(skillNames)].slice(0, 8),
    topNames(knowledge.get(code) || [], 6),
    topNames(abilities.get(code) || [], 6),
    topNames(activities.get(code) || [], 6),
    topNames(context.get(code) || [], 6),
    topNames(styles.get(code) || [], 6),
    software.get(code) || [],
    zone,
    zone ? (zoneNames.get(zone) || '') : '',
    highPoints,
    (related.get(code) || []).sort((left, right) => left.index - right.index).slice(0, 4).map(item => [item.code, item.title]),
  ]
})

const majors = []
for (const file of (await fs.readdir(path.join(root, 'knowledge-base/shared/02-majors'))).sort()) {
  if (!/^majors-\d+\.tsv$/.test(file)) continue
  const text = await fs.readFile(path.join(root, 'knowledge-base/shared/02-majors', file), 'utf8')
  for (const line of text.split('\n').slice(1)) {
    const [code, name] = line.replace(/\r$/, '').split('\t')
    if (code && name) majors.push([code, name])
  }
}
if (majors.length !== 852) throw new Error(`本科专业目录应为 852 条，实际 ${majors.length}`)

const outDir = path.join(root, 'shared/career-knowledge')
await fs.mkdir(outDir, { recursive: true })
const generatedNote = '// Generated by scripts/import-onet.mjs from the official O*NET 31.0 text release. Do not edit.\n'
await fs.writeFile(path.join(outDir, 'cards.mjs'), `${generatedNote}export const cards = ${JSON.stringify(cards)}\n`, 'utf8')
await fs.writeFile(path.join(outDir, 'majors.mjs'), `${generatedNote}export const majors = ${JSON.stringify(majors)}\n`, 'utf8')

const manifest = {
  source: 'O*NET 31.0 Database',
  publisher: 'U.S. Department of Labor, Employment and Training Administration',
  release: 'August 2026',
  license: 'CC BY 4.0',
  license_url: 'https://creativecommons.org/licenses/by/4.0/',
  download_url: 'https://www.onetcenter.org/dl_files/database/db_31_0_text.zip',
  zip_sha256: '6883548adf5fde64cf6f801b35d15519c9225f2732c3cab0e281c652d16b23a9',
  trademark: 'O*NET® is a trademark of the U.S. Department of Labor, Employment and Training Administration.',
  note: '卡片只保留追溯所需的文本和官方高点字母。重要性、水平、兴趣数值和相关度层级只用于摘录，不写入卡片，也不作为学生匹配分。',
  files: {
    'Occupation Data.txt': occupationCount,
    'Task Statements.txt': taskCount,
    'Essential Skills.txt': essentialCount,
    'Transferable Skills.txt': transferableCount,
    'Software Skills.txt': softwareCount,
    'Knowledge.txt': knowledgeCount,
    'Abilities.txt': abilityCount,
    'Work Activities.txt': activityCount,
    'Work Context.txt': contextCount,
    'Work Styles.txt': styleCount,
    'Job Zones.txt': zoneCount,
    'Job Zone Reference.txt': zoneRefCount,
    'Career Interest Types.txt': interestCount,
    'Related Occupations.txt': relatedCount,
  },
  cards: cards.length,
}
await fs.writeFile(path.join(root, 'knowledge-base/shared/05-occupations/onet-31.0-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`imported ${cards.length} occupations, ${majors.length} majors`)
