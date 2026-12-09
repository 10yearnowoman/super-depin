/**
 * Probe selection follows the control shape of DualEngine-CareerAgent's
 * orchestrator: decide which retrieval runs, keep fields separate, cite
 * source ids. It does not copy weighted matching, composite scores, or
 * match percentages.
 *
 * MIT License
 * Copyright (c) 2025 gu-dsan6725
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { lookupMajor, retrieveCareer } from './retrieve.mjs'

export const PROBE_NAMES = ['专业', '职业', '任务', '技能', '路径', '信息缺口']

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const casePath = path.join(root, 'knowledge-base/assessment/counseling-cases/depin-adapted.jsonl')
const fieldLabel = { major: '专业', direction: '目标', experience: '经历' }
let caseCache

function elapsed(started) {
  return Math.round((performance.now() - started) * 1000) / 1000
}

function loadCases() {
  if (caseCache) return caseCache
  try {
    const text = fs.readFileSync(casePath, 'utf8')
    caseCache = { status: 'loaded', rows: text.split('\n').filter(Boolean).map(line => JSON.parse(line)) }
  } catch (error) {
    caseCache = { status: 'error', rows: [], message: error instanceof Error ? error.message : 'read_failed' }
  }
  return caseCache
}

export function resetCaseCache() {
  caseCache = undefined
}

export function profileFromForm(form = {}) {
  const situation = String(form.basicSituation || '')
  const line = (label) => {
    const match = situation.match(new RegExp(`(?:^|\\n)${label}(?:（[^）]*）)?：([^\\n]+)`))
    return match ? match[1].trim() : ''
  }
  const direction = String(form.direction || line('意向方向') || '').trim()
  const goal = String(form.goal || '').replace(/^学生自述的意向方向：/, '').trim()
  return {
    school: String(form.school || line('学校') || '').trim(),
    major: String(form.major || line('专业') || '').trim(),
    grade: String(form.grade || line('年级') || '').trim(),
    city: String(form.city || line('城市') || '').trim(),
    direction: direction || goal,
    experience: String(form.experience || line('经历') || '').trim(),
    question: String(form.question || form.concern || '').trim(),
    goal,
    concern: String(form.concern || '').trim(),
    scores: form.scores && typeof form.scores === 'object' ? form.scores : null,
    duration: form.duration === '25' ? '25' : '30',
    durationRequested: String(form.duration || '30'),
  }
}

export function selectProbes(profile) {
  const text = [profile.direction, profile.question, profile.goal, profile.concern].filter(Boolean).join('\n')
  let decision = 'exploration'
  if (/转行|改行|换专业|转向/.test(text)) decision = 'career_change'
  else if (/取舍|比较|还是|哪一个|哪个/.test(text)) decision = 'compare'
  else if (/技能|积累|课程|证书|作品/.test(text)) decision = 'skill'
  else if (/限制|时间不够|家里|费用|现实条件|不能去/.test(text)) decision = 'constraint'
  else if (/路径|发展|以后怎么|晋升/.test(text)) decision = 'path'
  else if (/选择|方向/.test(text)) decision = 'career_choice'
  const sets = {
    exploration: ['专业', '职业', '信息缺口'],
    career_choice: ['专业', '职业', '任务', '信息缺口'],
    compare: ['专业', '职业', '任务', '路径', '信息缺口'],
    skill: ['专业', '技能', '任务', '信息缺口'],
    constraint: ['职业', '信息缺口'],
    path: ['专业', '职业', '路径', '信息缺口'],
    career_change: ['专业', '职业', '任务', '路径', '信息缺口'],
  }
  return { decision, selected: sets[decision] }
}

function skipped(name, decision) {
  return {
    name,
    trigger: `决策问题：${decision}，本次未选择该探头`,
    request: null,
    knowledge_base: knowledgeBase(name),
    records: [],
    status: 'skipped',
    duration_ms: 0,
    supports_judgment: '',
    gaps: [],
  }
}

function knowledgeBase(name) {
  if (name === '专业') return 'knowledge-base/shared/02-majors（教育部2026本科专业目录，来源 S05）'
  if (name === '信息缺口') return '学生原文与本次检索缺口'
  return 'knowledge-base/shared/05-occupations（O*NET 31.0，CC BY 4.0）'
}

function base(name, decision, request, started) {
  return {
    name,
    trigger: `决策问题：${decision}`,
    request,
    knowledge_base: knowledgeBase(name),
    records: [],
    status: 'not_found',
    duration_ms: elapsed(started),
    supports_judgment: 'J1',
    gaps: [],
  }
}

function occupationCards(retrieval) {
  const records = []
  for (const group of retrieval?.groups || []) {
    for (const card of group.occupations) {
      if (records.some(item => item.id === card.code)) continue
      records.push({
        id: card.code,
        source: 'O*NET 31.0，CC BY 4.0',
        title: card.title,
        tasks: (card.tasks || []).slice(0, 2),
        skills: (card.skills || []).slice(0, 4),
        related: (card.related || []).slice(0, 3),
        job_zone: card.job_zone,
        job_zone_name: card.job_zone_name,
      })
    }
  }
  return records
}

function caseLookup(decision, started) {
  const loaded = loadCases()
  if (loaded.status === 'error') {
    return { status: 'error', records: [], duration_ms: elapsed(started), gaps: ['咨询案例知识库读取失败'] }
  }
  const records = loaded.rows.filter(row => row.decision === decision).slice(0, 2).map(row => ({
    id: row.id,
    source: row.source_dataset,
    source_record_id: row.source_record_id,
    license: row.license,
    summary: row.localized_summary,
  }))
  return {
    status: records.length ? 'found' : 'not_found',
    records,
    duration_ms: elapsed(started),
    gaps: records.length ? [] : ['没有对上的咨询案例'],
  }
}

function failed(name, decision, request, started, error) {
  return {
    ...base(name, decision, request, started),
    status: 'error',
    duration_ms: elapsed(started),
    supports_judgment: '',
    gaps: [`探头失败：${String(error?.message || error).slice(0, 180)}`],
  }
}

export function runProbes(profile) {
  const normalized = {
    school: '', major: '', grade: '', city: '', direction: '', experience: '', question: '', goal: '', concern: '',
    ...profile,
  }
  const { decision, selected } = selectProbes(normalized)
  const request = {
    major: normalized.major || '',
    direction: normalized.direction || '',
    experience: normalized.experience || '',
  }
  let retrieval = null
  let retrievalError = null
  const needsCards = selected.some(name => ['职业', '任务', '技能', '路径'].includes(name))
  if (needsCards) {
    const started = performance.now()
    try {
      retrieval = retrieveCareer(request)
      retrieval.duration_ms = elapsed(started)
    } catch (error) {
      retrievalError = error
    }
  }
  const cards = occupationCards(retrieval)
  const logs = PROBE_NAMES.map(name => {
    if (!selected.includes(name)) return skipped(name, decision)
    const started = performance.now()
    try {
      if (name === '专业') {
        const hit = normalized.major ? lookupMajor(normalized.major) : null
        const log = base(name, decision, { major: normalized.major || '' }, started)
        log.status = hit ? 'found' : 'not_found'
        log.records = hit ? [{ id: hit.code, source: '教育部2026本科专业目录，来源 S05', title: hit.name }] : []
        log.gaps = hit ? [] : [normalized.major ? '专业目录中没有这条名称' : '专业未填写']
        log.duration_ms = elapsed(started)
        return log
      }
      if (retrievalError && name !== '信息缺口') return failed(name, decision, request, started, retrievalError)
      if (name === '职业') {
        const log = base(name, decision, request, started)
        log.records = cards.map(card => ({ id: card.id, source: card.source, title: card.title }))
        log.status = cards.length ? 'found' : 'not_found'
        log.gaps = [
          ...(cards.length ? [] : ['专业、目标或经历没有对上职业标题']),
          ...(retrieval?.missed_fields || []).map(field => `${fieldLabel[field] || field}未检索到`),
        ]
        log.duration_ms = elapsed(started)
        return log
      }
      if (name === '任务') {
        const log = base(name, decision, request, started)
        log.records = cards.flatMap(card => card.tasks.map(task => ({ id: card.id, source: card.source, title: task })))
        log.status = log.records.length ? 'found' : 'not_found'
        log.gaps = log.records.length ? [] : ['没有可引用的任务摘录']
        log.duration_ms = elapsed(started)
        return log
      }
      if (name === '技能') {
        const log = base(name, decision, request, started)
        log.records = cards.flatMap(card => card.skills.map(skill => ({ id: card.id, source: card.source, title: skill })))
        log.status = log.records.length ? 'found' : 'not_found'
        log.gaps = log.records.length ? [] : ['没有可引用的技能摘录']
        log.duration_ms = elapsed(started)
        return log
      }
      if (name === '路径') {
        const log = base(name, decision, request, started)
        log.records = cards.flatMap(card => (card.related || []).map(item => ({
          id: item.code,
          source: `${card.source}；从 ${card.id} 的相关职业字段摘出`,
          title: item.title,
          via: card.id,
          job_zone: card.job_zone,
          job_zone_name: card.job_zone_name,
        })))
        log.status = log.records.length ? 'found' : 'not_found'
        log.gaps = log.records.length ? [] : ['没有可引用的相关职业或准备水平分组']
        log.duration_ms = elapsed(started)
        return log
      }
      const gaps = []
      if (!normalized.major) gaps.push('专业未填写')
      if (!normalized.experience) gaps.push('经历未填写')
      if (!normalized.city) gaps.push('城市未知')
      if (!normalized.question && !normalized.concern) gaps.push('学生没有说出要解决的问题')
      gaps.push('中国招聘资格、开放状态和时间安排未知')
      for (const field of retrieval?.missed_fields || []) gaps.push(`${fieldLabel[field] || field}未检索到`)
      const log = base(name, decision, { city: normalized.city || '', experience: normalized.experience || '' }, started)
      log.status = 'found'
      log.records = gaps.map((gap, index) => ({ id: `gap-${index + 1}`, source: '学生原文与本次检索', title: gap }))
      log.gaps = gaps
      log.duration_ms = elapsed(started)
      return log
    } catch (error) {
      return failed(name, decision, request, started, error)
    }
  })
  const caseHost = logs.find(log => log.name === '职业' && log.status !== 'skipped')
    || logs.find(log => ['技能', '任务', '路径'].includes(log.name) && log.status !== 'skipped')
  if (caseHost) {
    caseHost.case_lookup = caseLookup(decision, performance.now())
    caseHost.gaps = [...caseHost.gaps, ...caseHost.case_lookup.gaps]
  }
  return { decision, selected, logs, cards }
}
