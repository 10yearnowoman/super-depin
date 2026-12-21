import { describe, expect, it } from 'vitest'
import questionBank from './question-bank.mjs'
import { scoreAssessment } from './scoring.mjs'
import { buildAssessmentReport } from './report-model.mjs'

const sample = {RIASEC:{R:25,I:50,A:75,S:90,E:50,C:70},BIG5:{E:52.5,A:75,C:80,N:62.5,O:77.5},VALUES:{TF:50,GM:41.7,AU:58.3,SE:91.7,EC:50,SV:83.3,CH:50,LS:91.7}}
function recordForScores(scores=sample,profile={name:'林知遥',major:'公共事业管理',grade:'大三'}){
  const answers={}
  for(const [section,dimensions] of Object.entries(scores)){
    for(const [code,score] of Object.entries(dimensions)){
      const qs=questionBank.questions.filter(q=>q.section===section&&q.domain===code)
      let remaining=Math.round(qs.length*(1+score/25))-qs.length
      for(const q of qs){
        const adjusted=1+Math.min(4,remaining)
        remaining-=adjusted-1
        answers[q.id]=q.keyed==='-'?6-adjusted:adjusted
      }
    }
  }
  return {profile, answers, result:scoreAssessment(answers)}
}
const flatScore = score => Object.fromEntries(Object.entries(sample).map(([section,dimensions])=>[section,Object.fromEntries(Object.keys(dimensions).map(code=>[code,score]))]))

describe('independent A assessment report',()=>{
  it('uses the stored scoring engine output with all 19 dimensions and the approved sample ties',()=>{
    const record=recordForScores()
    expect(record.result.scores).toEqual(sample)
    const report=buildAssessmentReport(record)
    expect(report.groups.map(group=>group.items.length)).toEqual([6,5,8])
    expect(report.groups.map(group=>group.items.map(item=>item.code).join(','))).toEqual(['R,I,A,S,E,C','E,A,C,N,O','TF,GM,AU,SE,EC,SV,CH,LS'])
    expect(report.groups[0].summary).toContain('SAC')
    expect(report.groups[2].highNames).toEqual(['安全稳定','生活平衡'])
    expect(report.groups[2].highScore).toBe(91.7)
    expect(report.groups[1].items.find(item=>item.code==='N').reading).toContain('情绪敏感性计分方向')
    expect(report.completion).toBe(104)
    for(const group of report.groups){
      expect(group.items.map(item=>item.score)).toEqual(Object.values(sample[group.section]))
      expect(group.items.every(item=>item.meaning&&item.reading.includes(String(item.score)))).toBe(true)
    }
  })
  it.each([0,50,100])('handles equal scores of %s without false ranking or a forced interest code',score=>{
    const report=buildAssessmentReport(recordForScores(flatScore(score)))
    for(const group of report.groups){
      expect(group.highScore).toBe(score)
      expect(group.highNames).toHaveLength(group.items.length)
      expect(group.summary).toContain('同分')
      expect(group.items.every(item=>item.reading.includes(String(score)))).toBe(true)
    }
    expect(report.groups[0].summary).not.toMatch(/前三维兴趣组合/)
  })
  it('does not resolve a tied third interest by code order',()=>{
    const scores=structuredClone(sample)
    scores.RIASEC.C=75; scores.RIASEC.E=75
    const report=buildAssessmentReport(recordForScores(scores))
    expect(report.groups[0].summary).not.toMatch(/前三维兴趣组合/)
    expect(report.groups[0].summary).toContain('企业型')
    expect(report.groups[0].summary).toContain('常规型')
  })
  it('does not copy personal intentions, answers, drafts or credentials or mutate the original',()=>{
    const record=recordForScores(sample,{name:'虚拟学生',major:'测试专业',grade:'大三',question:'SECRET_QUESTION',direction:'SECRET_DIRECTION',experience:'SECRET_EXPERIENCE'})
    record.access_code='SECRET_CODE'
    record.draft={script:'SECRET_SCRIPT',sections:[{body:'SECRET_BODY'}]}
    const snapshot=structuredClone(record)
    const value=buildAssessmentReport(record)
    const serialized=JSON.stringify(value)
    expect(serialized).not.toContain('SECRET_')
    expect(serialized).not.toContain('R001')
    expect(record).toEqual(snapshot)
    expect(buildAssessmentReport(record)).toEqual(value)
  })
  it.each([undefined,null,NaN,Infinity,-1,101,'90'])('rejects unusable score %s only for the report',score=>{
    const record=recordForScores()
    record.result.scores.RIASEC.R=score
    expect(()=>buildAssessmentReport(record)).toThrow('assessment_report_score_unavailable')
  })
  it('does not interpret an unknown instrument version as the current one',()=>{
    const record=recordForScores()
    record.result.version='unrecognized'
    expect(()=>buildAssessmentReport(record)).toThrow('assessment_report_version_unavailable')
  })
  it('preserves the long identity fields rather than truncating or mixing names',()=>{
    const profile={name:'长'.repeat(80),major:'长'.repeat(200),grade:'长'.repeat(80)}
    expect(buildAssessmentReport(recordForScores(sample,profile)).profile).toEqual(profile)
  })
})
