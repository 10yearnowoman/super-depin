import { describe, expect, it } from 'vitest'
import { DeepSeekProvider, MockProvider } from './providers.mjs'
import { loadKnowledge } from './knowledge.mjs'

describe('provider and whitelist', () => {
  it('sends career context through the existing DeepSeek provider with assessment and zero-sales boundaries', async () => {
    const form = { basicSituation: '学校：合成大学', resumeText: '合成简历', goal: '学生自述方向', concern: '合成困惑', teacherNotes: '合成顾问观察', focus: '19维测评摘要；不是能力或百分位结论', duration: '30' }
    let request
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (_url, options) => {
      request = JSON.parse(options.body)
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ internal_analysis: {}, recommended_reply: '【0—30分钟】结合已提供材料逐项核实。' }) } }] }), { status: 200 })
    }
    try {
      const provider = new DeepSeekProvider({ DEEPSEEK_API_KEY: 'synthetic-test-key', DEEPSEEK_BASE_URL: 'http://127.0.0.1:9999', DEEPSEEK_MODEL: 'test-model' })
      await provider.generate({ mode: 'career_script', form, action: 'reanalyze', knowledge: { text: '仅公开知识' } })
    } finally {
      globalThis.fetch = originalFetch
    }
    const user = JSON.parse(request.messages[1].content)
    expect(user.form).toEqual(form)
    expect(user.probe_log.some(item => item.name === '职业' && item.status !== 'skipped')).toBe(true)
    expect(request.messages[0].content).toContain('全程零销售')
    expect(request.messages[0].content).toContain('未经验证的百分位')
    expect(request.messages[0].content).toContain('未知经历、招聘要求、企业岗位和结果不得补造')
  })

  it('loads only mode-specific public knowledge', async () => {
    const student = await loadKnowledge('student_reply')
    expect(student.files).toContain('agent/system/identity.md')
    expect(student.files).not.toContain('INTERNAL_RESTRICTED_KNOWLEDGE.md')
    expect(student.files.some((file) => file.startsWith('migration/'))).toBe(false)
    const career = await loadKnowledge('career_script')
    expect(career.files).not.toContain('agent/knowledge/pricing.md')
  })

  it('does not add product sales to career mock output', async () => {
    const provider = new MockProvider()
    const result = await provider.generate({ mode: 'career_script', form: { basicSituation: '海外硕士应届', goal: '内容运营', duration: '30' }, action: 'reanalyze' })
    expect(result.recommended_reply).not.toMatch(/24800|26800|32800|55800|购买|报价|促签/)
    expect(result.internal_analysis.risk_flags.join('')).toContain('零销售')
    expect(result.execution_path).toBe('no_api_key_deterministic')
    expect(result.probe_log.some(item => item.duration_ms >= 0)).toBe(true)
    expect(result.quality_review.generator_self_score).toBeNull()
  })

  it('keeps everyday student replies out of product sales', async () => {
    const provider = new MockProvider()
    const result = await provider.generate({ mode: 'student_reply', form: { studentMessage: '我还没有想好方向。' }, action: 'reanalyze' })
    expect(result.recommended_reply).not.toMatch(/99 元|199 元|299 元|24800|26800|32800|55800|购买|报价|促签/)
  })

  it('keeps product pricing and manual-review states separated', async () => {
    const provider = new MockProvider()
    const cases = [
      ['初步职业规划', '99 元', false], ['中文简历优化', '199 元', false], ['完整职业规划', '299 元', false],
      ['远程PTA', '24800 元', false], ['远程人事实习', '24800 元', false], ['人事实地实习', '26800 元', false],
      ['应届生求职陪跑', '32800 元', false], ['实习科研双料项目', '55800 元', false],
      ['全职岗位匹配及内推', '50 万元人民币以上', true], ['一对一科研', '待人工确认', true],
    ]
    for (const [product, price, manual] of cases) {
      const result = await provider.generate({ mode: 'product_consultation', form: { product, explicitPriceFollowup: true }, action: 'reanalyze' })
      expect(result.recommended_reply).toContain(price)
      expect(result.internal_analysis.manual_review_required).toBe(manual)
    }
  })

  it('retains the confirmed internship timing knowledge', async () => {
    const knowledge = await loadKnowledge('product_consultation')
    const internship = knowledge.text
    expect(internship).toContain('10—20 分钟')
    expect(internship).toContain('最长可到 3 天')
    expect(internship).toContain('1—2 周')
    expect(internship).toContain('2—3 个月')
    expect(internship).toContain('3—4 个工作日')
  })

  it('locks analysis fields during language refinement', async () => {
    const provider = new MockProvider()
    const initial = await provider.generate({ mode: 'product_consultation', form: { product: '中文简历优化', explicitPriceFollowup: true }, action: 'reanalyze' })
    const refined = await provider.generate({ mode: 'product_consultation', form: {}, action: 'warmer', snapshot: initial })
    expect(refined.internal_analysis).toEqual(initial.internal_analysis)
    expect(refined.facts_used).toEqual(initial.facts_used)
  })
})
