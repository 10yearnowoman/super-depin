import { describe, it, expect } from 'vitest'
import { deliverCareer, requestConsultation } from './deliver.mjs'
import { loadKnowledge } from '../../server/knowledge.mjs'
import { composeMaterials } from './report.mjs'

describe('teacher conversations', () => {
  it('leaves room for a student to disagree, with no fixed agenda or lookup requirement', () => {
    const scores = { RIASEC:{ A:95, R:20 } }
    const base = { scores, question:'软件开发和校园媒体，我该怎么取舍' }
    const a = deliverCareer({ ...base, experience:'写过课程小程序', duration:'30' })
    const b = deliverCareer({ ...base, experience:'为校刊做过采访', duration:'25' })
    expect(a.recommended_reply).toContain('先从软件开发')
    expect(b.recommended_reply).toContain('先从采访编辑')
    expect(a.recommended_reply).toContain('如果他觉得不像自己')
    expect(a.recommended_reply).not.toMatch(/分钟｜|未检索到|Job Zone/)
    expect(a).not.toHaveProperty('quality_review')
    expect(deliverCareer({concern:'想试试一个还没有名字的方向'}).recommended_reply).toContain('还没有名字')
  })

  it('keeps slides separate from report text and preserves teacher edits', () => {
    const baseline = { sections:[{id:'holland',body:'艺术型 92\n旧文'},{id:'path',body:'本地建议'}], slides:[] }
    const materials = { report:{holland:'用作品举例',path:'职业路径'}, slides:[{title:'选哪条路',body:'用一张图说说看'}] }
    const output = composeMaterials(baseline, materials, {path:'老师说的原话'})
    expect(output.slides).toEqual(materials.slides)
    expect(output.sections.map(s=>s.body)).toEqual(['艺术型 92\n用作品举例','老师说的原话'])
  })

  it('retries a broken response once, never a valid freeform reply', async () => {
    let attempts = 0
    const response = await requestConsultation(async () => {
      if (++attempts === 1) throw new SyntaxError()
      return { recommended_reply:'预算 299 元' }
    })
    expect(attempts).toBe(2)
    expect(response.recommended_reply).toBe('预算 299 元')
  })

  it('keeps career prompts independent of sales modes', async () => {
    const career = await loadKnowledge('career_script')
    expect(career.text).toContain('五分钟')
    expect(career.text).not.toMatch(/核验|门禁|probe_log|九环节|pricing.md/)
    expect((await loadKnowledge('product_consultation')).files).toContain('agent/knowledge/pricing.md')
    expect((await loadKnowledge('student_reply')).files).toContain('agent/knowledge/career_direction.md')
  })
})
