import { describe, expect, it } from 'vitest'
import { assessmentResolveErrorMessage, buildCareerContext } from './CareerDeliveryPanel'

describe('assessment resolution errors', () => {
  it('distinguishes malformed code, missing Preview record, and service failure with HTTP evidence', () => {
    expect(assessmentResolveErrorMessage(400, 'invalid_access_code')).toContain('访问码格式错误')
    expect(assessmentResolveErrorMessage(404, 'assessment_not_found')).toContain('当前Cloudflare测试环境未找到')
    expect(assessmentResolveErrorMessage(503, 'assessment_service_unavailable')).toContain('服务异常')
    expect(assessmentResolveErrorMessage(503, 'assessment_schema_missing')).toContain('003_assessment.sql')
    expect(assessmentResolveErrorMessage(503, 'agent_access_rate_limit_schema_missing')).toContain('尚未被判定为错误')
    expect(assessmentResolveErrorMessage(404, 'assessment_not_found')).toContain('HTTP 404 · assessment_not_found')
  })
})

describe('assessment context for the existing career_script mode', () => {
  it('maps profile and all 19 scores while excluding the access code and raw answers', () => {
    const scores = {
      RIASEC: { R: 10, I: 20, A: 30, S: 40, E: 50, C: 60 },
      BIG5: { E: 11, A: 22, C: 33, N: 44, O: 55 },
      VALUES: { TF: 12, GM: 23, AU: 34, SE: 45, EC: 56, SV: 67, CH: 78, LS: 89 },
    }
    const record = {
      profile: { name: '合成姓名', school: '示例大学', major: '设计学', grade: '大三', city: '杭州', direction: '用户研究', experience: '学生自述经历', question: '如何验证方向' },
      instrument_version: 'depin-standard-104-v1.0', consent_version: 'test', consent_at: 1, submitted_at: 2,
      answers: Object.fromEntries([
        ...Array.from({ length: 30 }, (_, index) => `R${String(index + 1).padStart(3, '0')}`),
        ...Array.from({ length: 50 }, (_, index) => `B${String(index + 1).padStart(3, '0')}`),
        ...Array.from({ length: 24 }, (_, index) => `V${String(index + 1).padStart(3, '0')}`),
      ].map(id => [id, 3])),
      result: { version: 'depin-standard-104-v1.0', scores, r_code: 'RIA', top_values: ['LS', 'CH', 'SV'] },
      access_code: 'must-not-pass',
    }

    const context = buildCareerContext(record)

    expect(context.basicSituation).toContain('学校：示例大学')
    expect(context.basicSituation).toContain('经历（学生自述，尚未核验）：学生自述经历')
    expect(context.goal).toBe('学生自述的意向方向：用户研究')
    expect(context.concern).toBe('如何验证方向')
    expect(context.resumeText).toBe('')
    expect(context.focus).toContain('现实型 10')
    expect(context.focus).toContain('情绪敏感性 44')
    expect(context.focus).toContain('生活平衡 89')
    expect(context.focus).toContain('不代表能力、招聘资格或岗位适合度')
    expect(JSON.stringify(context)).not.toContain('must-not-pass')
    expect(JSON.stringify(context)).not.toContain('access_code')
    expect(JSON.stringify(context)).not.toContain('R001')
  })
})
