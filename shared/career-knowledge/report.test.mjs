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

  it('uses the same scores with different experience and independently written meeting pages', async () => {
    const technical = reportFor({ major:'计算机科学与技术', experience:'做过一个小程序' })
    const editorial = reportFor({ major:'计算机科学与技术', experience:'在校刊做过采访' })
    expect(technical.sections.slice(1,4)).toEqual(editorial.sections.slice(1,4))
    expect(technical.sections[6].body).not.toBe(editorial.sections[6].body)
    expect(editorial.slides[0].body).not.toBe(editorial.sections[0].body)
    expect(textOf(editorial)).not.toMatch(/Job Zone|Software Developers|未检索到/)
    expect((await loadAssessmentKnowledge()).files).toEqual((await loadKnowledge('career_script')).files)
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
