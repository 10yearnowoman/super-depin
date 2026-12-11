import { describe, expect, it } from 'vitest'
import { knowledgeFor } from './runtime'
import { buildMeta } from '../_generated/build-meta'
import { advisorInstruction, planningService } from '../../shared/advisor-context.mjs'
import { careerInstruction } from '../../shared/career-knowledge/deliver.mjs'

describe('independent workbench knowledge', () => {
  it('keeps the same professional context while isolating commercial and assessment material', async () => {
    const form = {major:'机械工程', studentMessage:'机械专业能做什么工作？', product:'完整职业规划', scores:{}}
    const student = await knowledgeFor('student_reply', form)
    const product = await knowledgeFor('product_consultation', form)
    const career = await knowledgeFor('career_script', form)
    const studentPrompt = advisorInstruction('student_reply', form, student)
    const productPrompt = advisorInstruction('product_consultation', form, product)
    const careerPrompt = career.text + careerInstruction(form, 'reanalyze')
    for (const prompt of [studentPrompt, productPrompt, careerPrompt]) {
      expect(prompt).toContain('机械设计')
      expect(prompt).toContain('设备厂')
    }
    expect(studentPrompt).not.toMatch(/299 元|兴趣量表|报价流程/)
    expect(productPrompt).toContain('299 元')
    expect(productPrompt).not.toContain('兴趣量表')
    expect(careerPrompt).toContain('兴趣量表')
    expect(careerPrompt).not.toMatch(/299 元|销售与事实压力|7-14 天/)
    expect(new Set(Object.values(buildMeta.versions)).size).toBe(4)
  })

  it('uses stage, direction and live answers when selecting career topics', async () => {
    const study = await knowledgeFor('career_script', {major:'金融学', concern:'想去香港读研'})
    expect(study.text).toContain('港澳与海外升学')
    expect(study.text).not.toMatch(/教师资格|法律职业资格|兴趣量表/)
    const law = await knowledgeFor('career_script', {major:'法学', answer:'我想考公，也在准备法考'})
    expect(law.text).toContain('公务员与事业单位')
    expect(law.text).toContain('法律职业资格')
    expect(law.text).not.toContain('港澳与海外升学')
    const teaching = await knowledgeFor('career_script', {goal:'教师编', scores:{}, segment:'roles'})
    expect(teaching.text).toContain('教师资格')
    expect(teaching.text).not.toContain('兴趣量表')
  })

  it('keeps fixed planning fees separate from selected job quotes and aftersales', async () => {
    const form = {product:'完整职业规划', studentMessage:'费用是多少，包含什么？'}
    const knowledge = await knowledgeFor('product_consultation', form)
    const draft = {facts_used:[],internal_analysis:{},recommended_reply:'已有岗位报价'}
    const result = planningService(form, knowledge, draft)
    expect(result.recommended_reply).toContain('299元')
    expect(result.recommended_reply).toContain('职业规划报告')
    expect(planningService({studentMessage:'想问 299 元职业规划'}, knowledge, draft)).toEqual(result)
    expect(planningService({studentMessage:'初步职业规划费用'}, knowledge, draft)).toBe(draft)
    expect(planningService({...form,salesContext:{selected_job_id:'sample'}}, knowledge, draft)).toBe(draft)
    const refund = await knowledgeFor('product_consultation', {...form,studentMessage:'可以退款吗？'})
    expect(refund.text).not.toContain('299 元')
    expect(refund.text).toContain('退款')
  })
})
