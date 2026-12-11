import {describe, expect, it} from 'vitest'
import {brief} from './brief.mjs'
import {careerInstruction, deliverCareer} from './deliver.mjs'
import {buildCareerReport} from './report.mjs'
import {cards, sources} from '../../knowledge-base/career/03-roles/arts-cards.mjs'
import {questions} from '../../knowledge-base/career/03-roles/arts-questions.mjs'

const titles = profile => brief(profile).roles.map(r=>r.title)

describe('arts handbook in consultation and teacher preparation',()=>{
  it('connects each of the twelve scenes to public sample postings and interview guidance',()=>{
    expect(Object.keys(cards)).toHaveLength(12)
    expect(Object.values(questions).flat()).toHaveLength(15)
    for(const role of Object.values(cards)){
      for(const field of ['entry','day','hiring','risk','ask','sample']) expect(role[field]).toBeTruthy()
      expect(role.refs.length).toBeGreaterThan(0)
      for(const n of role.refs) expect(new URL(sources[n].url).protocol).toBe('https:')
    }
  })
  it('compares teaching and editing, then accounts for degree and subject separately',()=>{
    const profile={major:'汉语言文学（师范）',grade:'大三',question:'家里想让我考编，自己想考研'}
    expect(titles(profile)).toEqual(['青少年读物策划编辑','中学语文教师','综合文秘'])
    const update={...profile,replies:['不想当老师，我更想去大学出版社']}
    expect(titles(update)[0]).toBe('学术图书编辑')
    expect(titles(update)).not.toContain('中学语文教师')
    expect(brief(update).examples.join('')).toContain('学科要求')
    expect(brief(update).links.some(l=>l.label.includes('武汉大学出版社'))).toBe(true)
  })
  it('supports a plain language standalone consultation without changing the other agents',()=>{
    expect(careerInstruction({basicSituation:'大三，汉语言文学，家里希望考编'},'reanalyze')).toContain('中学语文教师')
    expect(titles({major:'新闻学',replies:['我想转软件开发']})).toContain('软件开发')
  })
  it('uses the live answer and lets a student reverse a previous decision',()=>{
    const form={major:'新闻学',goal:'品牌策略',answer:'我更想做市场调研，不做文案',segment:'continue'}
    const prompt=careerInstruction(form,'reanalyze')
    expect(prompt).toContain('定量市场研究员')
    expect(prompt).not.toContain('广告文案策划')
    expect(titles({major:'新闻学',replies:[form.answer,'我改主意了，想做文案']})[0]).toBe('广告文案策划')
    expect(brief({major:'新闻学',direction:'软件开发'}).questions).toBeUndefined()
    expect(titles({major:'机械工程'})).toContain('机械设计')
  })
  it('keeps private city text and mock tuition out of unrelated samples',()=>{
    const form={major:'050201',city:'自定义城市内容',goal:'海外市场',segment:'opening',includeMaterials:true}
    const prompt=careerInstruction(form,'reanalyze')
    expect(prompt).toContain('跨境电商运营')
    expect(prompt).toContain('测评5')
    expect(prompt).not.toMatch(/自定义城市内容|香港浸会大学|研究生及以上|https:\/\//)
    expect(careerInstruction({...form,concern:'香港读研学费'},'reanalyze')).toContain('18 万港币')
    expect(brief({major:'英语',answer:'不想做外贸，更想教客户用软件'}).roles[0].title).toContain('客户成功')
  })
  it('keeps the teacher reference cards separate from student materials across the three stages',()=>{
    const profile={major:'新闻学',direction:'品牌策略'}
    const chunks=['opening','roles','paths'].map(segment=>deliverCareer({...profile,segment}).recommended_reply)
    expect(chunks[0]).toContain('一个星期')
    expect(chunks[1]).toContain('音乐节')
    expect(chunks[1]).not.toContain('我会把这条路放在前面')
    expect(chunks[2]).toContain('第一份工作或者实习')
    const report=buildCareerReport({profile,result:{scores:{RIASEC:{},VALUES:{},BIG5:{}}}})
    expect(report.slides.some(page=>page.title==='广告客户执行（AE）')).toBe(true)
    expect(JSON.stringify(report)).not.toMatch(/众行互动|https:|招聘样本|手册/)
  })
})
