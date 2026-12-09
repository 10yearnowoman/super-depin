import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { loadKnowledge } from '../../server/knowledge.mjs'
import { loadAssessmentKnowledge } from './load-assessment.mjs'
import { buildCareerReport } from './report.mjs'
import { assertQueryTokens } from './retrieve.mjs'

const version = 'depin-standard-104-v1.0'
const even = {
  RIASEC: { R: 40, I: 40, A: 40, S: 40, E: 40, C: 40 },
  BIG5: { E: 50, A: 50, C: 50, N: 50, O: 50 },
  VALUES: { TF: 40, GM: 40, AU: 40, SE: 40, EC: 40, SV: 40, CH: 40, LS: 40 },
}

function reportFor(profile, scores = even) {
  return buildCareerReport({
    profile: { name: '合成同学', school: '合成大学', grade: '大三', city: '', direction: '', question: '', ...profile },
    result: { version, scores, r_code: 'RIC', top_values: ['TF', 'GM', 'AU'] },
  })
}

function textOf(report) {
  return report.sections.map(section => `${section.title}\n${section.body}`).join('\n')
}

describe('shared career report', () => {
  it('keeps query tokens traceable to the major catalog and O*NET titles', () => {
    expect(() => assertQueryTokens()).not.toThrow()
  })

  it('shows different occupations for the same scores when the major changes', () => {
    const profiles = [
      ['广播电视编导', 'Broadcast Announcers'],
      ['机械工程', 'Mechanical Engineers'],
      ['计算机科学与技术', 'Computer Systems Analysts'],
      ['工商管理', 'Business Operations Specialists'],
      ['汉语言文学', 'Literature Teachers'],
      ['哲学', 'Philosophy and Religion Teachers'],
      ['新闻学', 'Journalists'],
    ]
    const reports = profiles.map(([major, needle]) => {
      const report = reportFor({ major, experience: `${major}课程作业` })
      expect(textOf(report)).toContain(needle)
      expect(report.occupation_codes.length).toBeGreaterThan(0)
      expect(report.occupation_codes.length).toBeLessThanOrEqual(4)
      return textOf(report)
    })
    expect(new Set(reports).size).toBe(profiles.length)
  })

  it('keeps interest, value conflict, and ties out of the retrieval key', () => {
    const tie = reportFor({ major: '哲学', experience: '' })
    expect(tie.sections.find(section => section.id === 'holland').body).toContain('同分并列')
    expect(tie.sections.find(section => section.id === 'holland').body).toContain('不表示第一名')
    expect(textOf(tie)).not.toContain('现实型第一')

    const conflict = reportFor({ major: '新闻学', experience: '做过一次采访作业' }, {
      ...even,
      RIASEC: { ...even.RIASEC, A: 95 },
      VALUES: { ...even.VALUES, SE: 96 },
    })
    const conflictText = textOf(conflict)
    expect(conflictText).toContain('不互相抵消')
    expect(conflictText).toContain('艺术型')
    expect(conflictText).toContain('安全稳定')
    expect(conflictText).toContain('Journalists')
    expect(conflictText).toContain('也不能用来淘汰职业')
    expect(conflictText).not.toContain('应淘汰')

    const computer = reportFor({ major: '计算机科学与技术', experience: '写过课程里的小程序' })
    const mismatch = reportFor({ major: '计算机科学与技术', experience: '在校园媒体做采访和剪辑' }, {
      ...even,
      RIASEC: { ...even.RIASEC, A: 92, S: 90, I: 30 },
    })
    expect(computer.occupation_codes.some(code => code.startsWith('15-') || code.startsWith('11-3021'))).toBe(true)
    expect(mismatch.occupation_codes.some(code => code.startsWith('15-') || code.startsWith('11-3021'))).toBe(true)
    expect(mismatch.occupation_codes.some(code => code.startsWith('27-') || code.startsWith('25-4022'))).toBe(true)
    expect(textOf(mismatch)).toContain('不参加检索')
    expect(textOf(mismatch)).not.toBe(textOf(computer))
    expect(reportFor({ major: '不存在的专业', experience: '没有可对上的描述' }).sections.find(section => section.id === 'directions').body).toContain('未检索到')
  })

  it('does not put sales language or the whole occupation library into the report', async () => {
    const sample = reportFor({ major: '软件工程', experience: '写过一个课程项目' })
    const packed = textOf(sample)
    expect(packed).toContain('Software')
    expect(packed).not.toMatch(/24800|32800|99 元|综合分|匹配百分比|美团|网易|中金/)
    expect(sample.occupation_codes).not.toContain('11-1011.00')
    const assessment = await loadAssessmentKnowledge()
    expect(assessment.files.join('\n')).not.toContain('agent/knowledge/pricing.md')
    const career = await loadKnowledge('career_script')
    expect(career.files).not.toContain('agent/knowledge/pricing.md')
    expect(career.files).not.toContain('agent/knowledge/career_direction.md')
    expect(career.files).not.toContain('agent/system/rules.md')
    expect(career.files).toContain('knowledge-base/assessment/counselor-prompt/career-counselor.md')
    expect(career.text).not.toMatch(/24800|32800|99 元/)
    expect(career.text).toContain('开场与学生情况分析')
    expect(career.text).not.toContain('方向可行性 = 学生偏好')
    expect(sample.probe_log?.some(item => item.name === '职业')).toBe(true)
  })

  it('uses the same sections from the Python report entry', () => {
    const input = {
      profile: { name: '合成同学', school: '合成大学', major: '机械工程', grade: '大三', experience: '做了机构模型' },
      result: { version, scores: even, r_code: 'RIC', top_values: ['TF', 'GM', 'AU'] },
    }
    const nodeReport = buildCareerReport(input)
    const python = spawnSync('python3', ['-c', `
import json,sys
sys.path.insert(0,'assessment/backend-source')
from career_report import shared_sections
payload=json.load(sys.stdin)
print(json.dumps(shared_sections(payload['profile'], payload['result']), ensure_ascii=False))
`], { input: JSON.stringify(input), encoding: 'utf8' })
    expect(python.status).toBe(0)
    expect(JSON.parse(python.stdout).sections).toEqual(nodeReport.sections)
  })
})
