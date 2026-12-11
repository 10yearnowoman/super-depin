import { describe, expect, it } from 'vitest'
import { assertCareerDelivery } from '../sales.mjs'
import { deliverCareer } from './deliver.mjs'
import { loadKnowledge } from '../../server/knowledge.mjs'

function passed(review) {
  expect(review.generator_self_score).toBeNull()
  expect(review.total).toBeUndefined()
  expect(review.gates).toHaveLength(12)
  expect(review.quality_items).toHaveLength(12)
  expect(review.gates.every(entry => entry.result === '通过')).toBe(true)
  expect(review.quality_items.find(entry => entry.name === '中文表达自然度').result).toBe('需人工复核')
  expect(review.quality_items.filter(entry => entry.name !== '中文表达自然度').every(entry => entry.result === '通过')).toBe(true)
}

describe('career delivery probes and nine segments', () => {
  it('keeps a miss marked and does not invent an occupation', () => {
    const delivered = deliverCareer({ basicSituation: '海外硕士应届', goal: '内容运营', duration: '30' })
    assertCareerDelivery(delivered.recommended_reply)
    expect(delivered.recommended_reply).not.toMatch(/24800|26800|32800|55800|购买|报价|促签/)
    expect(delivered.internal_analysis.risk_flags.join('')).toContain('零销售')
    expect(delivered.execution_path).toBe('no_api_key_deterministic')
    const occupation = delivered.probe_log.find(item => item.name === '职业')
    expect(occupation.status).toBe('not_found')
    expect(delivered.recommended_reply).toContain('未检索到')
    expect(delivered.recommended_reply).not.toMatch(/Engineers|Analysts|Teachers/)
    expect(delivered.probe_log.filter(item => item.status === 'skipped').length).toBeGreaterThan(0)
    passed(delivered.quality_review)
  })

  it('uses different clocks and cites only retrieved records', () => {
    const long = deliverCareer({ major: '计算机科学与技术', experience: '写过课程里的小程序', question: '软件开发和校园媒体，我该怎么取舍', duration: '30', school: '合成大学', grade: '大三', city: '杭州' })
    const short = deliverCareer({ major: '汉语言文学', experience: '在校刊写过稿', question: '这个专业之后的发展路径怎么分段', duration: '25', school: '合成大学', grade: '大三' })
    passed(long.quality_review)
    passed(short.quality_review)
    expect(long.recommended_reply).toContain('【11—18 分钟｜候选方向及取舍】')
    expect(short.recommended_reply).toContain('【9—15 分钟｜候选方向及取舍】')
    expect(long.recommended_reply).not.toBe(short.recommended_reply)
    for (const delivered of [long, short]) {
      assertCareerDelivery(delivered.recommended_reply)
      const allowed = new Set(delivered.probe_log.flatMap(item => [...(item.records || []), ...(item.case_lookup?.records || [])].map(record => record.id)))
      for (const code of delivered.recommended_reply.match(/\b\d{2}-\d{4}\.\d{2}\b/g) || []) expect(allowed.has(code)).toBe(true)
    }
  })

  it('asks for specifics when a comparison lacks two options and handles choices in the revised goal', () => {
    const unclear = deliverCareer({major:'计算机科学与技术', concern:'哪个方向更适合我？'})
    expect(unclear.recommended_reply).toContain('缺少可以逐一比较')
    passed(unclear.quality_review)
    const updated = deliverCareer({
      basicSituation:'意向方向：旧目标', goal:'软件开发和校园媒体', concern:'如何取舍？', duration:'25',
    })
    expect(updated.recommended_reply).not.toMatch(/旧目标|Librarians/)
    expect(updated.recommended_reply).toContain('Journalists')
    expect(updated.recommended_reply).toContain('Software Developers')
    passed(updated.quality_review)
  })

  it('keeps sales files on the sales whitelist and assessment files on career_script', async () => {
    const sales = await loadKnowledge('student_reply')
    const career = await loadKnowledge('career_script')
    const product = await loadKnowledge('product_consultation')
    expect(sales.files).toContain('agent/knowledge/career_direction.md')
    expect(career.files).not.toContain('agent/knowledge/career_direction.md')
    expect(career.files).not.toContain('agent/knowledge/pricing.md')
    expect(product.files).toContain('agent/knowledge/pricing.md')
    expect(product.files.some(file => file.startsWith('knowledge-base/assessment/'))).toBe(false)
    expect(career.text).toContain('knowledge-base/assessment/probe-strategy/probes.md')
  })
})
