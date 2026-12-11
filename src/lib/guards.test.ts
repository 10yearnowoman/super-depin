import { describe, expect, it } from 'vitest'
import { hasForbiddenClaim, modeLabel } from './guards'

describe('runtime output guards', () => {
  it('flags explicit result guarantees', () => {
    expect(hasForbiddenClaim('保证入职')).toBe(true)
    expect(hasForbiddenClaim('最终由企业审核决定')).toBe(false)
  })
  it('maps task mode labels', () => {
    expect(modeLabel('student_reply')).toBe('回复学生')
    expect(modeLabel('product_consultation')).toBe('产品咨询')
  })
})
