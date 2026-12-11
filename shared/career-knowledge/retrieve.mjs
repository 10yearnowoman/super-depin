import { cards } from './cards.mjs'
import { majors } from './majors.mjs'
import { queryTokens } from './major-query-tokens.mjs'

const SPECIFIC_HIT_LIMIT = 4
const CARD_LIMIT = 4

function titleHead(title) {
  return title.split(/,\s*Except\b/i)[0]
}

function titleMatches(title, token) {
  const pattern = new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i')
  return pattern.test(titleHead(title))
}

function publicCard(row) {
  const [code, title, description, tasks, skills, knowledge, abilities, activities, context, styles, software, jobZone, jobZoneName, interestHighPoints, related] = row
  return {
    code,
    title,
    description,
    tasks,
    skills,
    knowledge,
    abilities,
    activities,
    context,
    styles,
    software,
    job_zone: jobZone || null,
    job_zone_name: jobZoneName || null,
    interest_high_points: interestHighPoints || '',
    related: related.map(([relatedCode, relatedTitle]) => ({ code: relatedCode, title: relatedTitle })),
  }
}

function hitsFor(token) {
  return cards.filter(row => titleMatches(row[1], token)).sort((left, right) => left[0].localeCompare(right[0]))
}

export function lookupMajor(name) {
  const trimmed = String(name || '').trim()
  if (!trimmed) return null
  const exact = majors.find(([, majorName]) => majorName === trimmed)
  if (exact) return { code: exact[0], name: exact[1] }
  const contained = majors.filter(([, majorName]) => trimmed.includes(majorName)).sort((left, right) => right[1].length - left[1].length)[0]
  return contained ? { code: contained[0], name: contained[1] } : null
}

function tokensIn(text) {
  const found = []
  for (const item of queryTokens) {
    if (text.includes(item.zh)) found.push({ zh: item.zh, en: item.en, source: 'major-catalog-substring' })
  }
  for (const word of text.match(/[A-Za-z][A-Za-z-]{3,}/g) || []) {
    found.push({ zh: word, en: word, source: 'query-latin' })
  }
  return found
}

export function retrieveField(field, text) {
  const source = String(text || '').trim()
  if (!source) return null
  // Media collections is a library occupation, not a campus newsroom.
  const newsroom = source.match(/校园媒体|校报|校刊|校园新闻/)
  const tokens = newsroom ? [{ zh: newsroom[0], en: 'Journalist', source: 'newsroom-query' }] : tokensIn(source)
  const grouped = tokens.map(token => ({ token, hits: hitsFor(token.en) })).filter(item => item.hits.length)
  if (!grouped.length) {
    return { field, text: source, evidence: [], occupations: [], truncated: false, status: 'not_found' }
  }
  const specific = grouped.filter(item => item.hits.length <= SPECIFIC_HIT_LIMIT)
  const chosen = (specific.length ? specific : [grouped.reduce((best, item) => item.hits.length < best.hits.length ? item : best)])
    .sort((left, right) => left.hits.length - right.hits.length || left.token.en.localeCompare(right.token.en))
  const seen = new Map()
  for (const item of chosen) {
    for (const row of item.hits) {
      const current = seen.get(row[0])
      if (current) current.evidence.push(item.token)
      else seen.set(row[0], { row, evidence: [item.token] })
    }
  }
  const ordered = [...seen.values()].sort((left, right) => left.row[0].localeCompare(right.row[0]))
  return {
    field,
    text: source,
    evidence: chosen.map(item => item.token),
    occupations: ordered.slice(0, CARD_LIMIT).map(item => ({ ...publicCard(item.row), evidence: item.evidence })),
    truncated: ordered.length > CARD_LIMIT,
    status: 'found',
  }
}

function capGroups(groups) {
  const total = groups.reduce((sum, group) => sum + group.occupations.length, 0)
  if (total <= CARD_LIMIT) return groups
  const queues = groups.map(group => [...group.occupations])
  const next = groups.map(group => ({ ...group, occupations: [], truncated: group.truncated }))
  let left = CARD_LIMIT
  while (left > 0 && queues.some(queue => queue.length)) {
    for (let index = 0; index < queues.length && left > 0; index += 1) {
      if (!queues[index].length) continue
      next[index].occupations.push(queues[index].shift())
      left -= 1
    }
  }
  for (let index = 0; index < groups.length; index += 1) {
    if (next[index].occupations.length < groups[index].occupations.length) next[index].truncated = true
  }
  return next
}

function compareOptions(text) {
  const segment = text.split(/[，。！？,?；\n]/).find(part => /还是|或是|或者|和|与|对比|相比|\bvs\.?\s/i.test(part))
  if (!segment) return []
  const options = segment.replace(/^(我想|我在|我该|我应该|纠结|想|选择|比较|对比|在|做|选)+/, '')
    .replace(/(之间|哪个|哪一个|怎么|如何|哪个更好|该选|选哪个|做取舍).*$/, '')
    .split(/还是|或是|或者|和|与|对比|相比|\bvs\.?\s/i)
    .map(item => item.trim().replace(/^(选|做|去)/, '')).filter(Boolean)
  return options.length === 2 && options.every(item => item.length <= 40) ? options : []
}

export function retrieveCareer(profile) {
  const question = profile.question?.trim() || ''
  const direction = profile.direction?.trim() || ''
  const options = /取舍|比较|还是|哪个|哪一个|对比|\bvs\b/i.test(question + ' ' + direction)
    ? [question, direction].map(compareOptions).find(pair => pair.length === 2) || [] : []
  const choices = options.map((option, index) => retrieveField('choice' + (index + 1), option))

  const groups = [
    ...choices,
    !choices.length && retrieveField('question', question),
    retrieveField('major', profile.major),
    retrieveField('direction', profile.direction),
    retrieveField('experience', profile.experience),
  ].filter(Boolean)
  return {
    major: lookupMajor(profile.major),
    comparison: choices.map(group => ({
      label: group.text,
      code: group.occupations[0]?.code,
      title: group.occupations[0]?.title,
      task: group.occupations[0]?.tasks[0],
    })),
    groups: capGroups(groups.filter(group => group.status === 'found')),
    missed_fields: groups.filter(group => group.status === 'not_found').map(group => group.field),
  }
}

export function assertQueryTokens() {
  const names = majors.map(([, name]) => name).join('\n')
  for (const token of queryTokens) {
    if (!names.includes(token.zh)) throw new Error(`查询词不在专业目录中：${token.zh}`)
    if (!hitsFor(token.en).length) throw new Error(`查询词对不上职业标题：${token.en}`)
  }
}
