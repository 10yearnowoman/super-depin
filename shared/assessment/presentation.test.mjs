import {describe,it,expect} from 'vitest'
import {buildPresentation,normalizePresentation,PAGE_IDS} from './presentation.mjs'
const profile={name:'林知遥',major:'公共事业管理',grade:'大三',city:'武汉',question:'家里想让我考编，我在考研和直接就业之间犹豫'}
const scores={RIASEC:{R:25,I:50,A:75,S:90,E:50,C:70},BIG5:{E:52.5,A:75,C:80,N:62.5,O:77.5},VALUES:{TF:50,GM:41.7,AU:58.3,SE:91.7,EC:50,SV:83.3,CH:50,LS:91.7}}
describe('editable presentation',()=>{
 it('shows nine approved pages, the original tied scores and all three paths without assuming a preference',()=>{
  const p=buildPresentation(profile,scores)
  expect(p.pages.map(x=>x.id)).toEqual(PAGE_IDS)
  expect(p.pages[0].title).toBe('林知遥同学职业规划测评')
  expect(p.pages[1].rows[2]).toEqual(['工作价值取向','安全稳定','91.7','生活平衡','91.7','社会服务','83.3'])
  expect(p.pages[2].rows.map(x=>x[0])).toEqual(['事业单位综合事务','社区项目专员','招聘运营'])
  expect(p.pages[4].rows.map(x=>x[0])).toEqual(p.pages[2].rows.map(x=>x[0]))
  expect(p.pages[4].rows.map(x=>x[2])).toEqual(['综合事务相关岗位','社区项目助理 / 专员','招聘助理 / 运营'])
  expect(JSON.stringify(p)).not.toContain('如果你喜欢社区项目')
  expect(normalizePresentation(p)).toEqual(p)
 })
 it('includes overseas study or specific qualification paths when relevant',()=>{
  const p=buildPresentation({...profile,major:'法学',question:'留学还是法考'},scores)
  expect(p.pages[5].title).toContain('海外')
  expect(p.pages[6].title).toContain('法考')
  expect(normalizePresentation(p)).toEqual(p)
 })
 it('preserves independent edits and rejects malformed page structure',()=>{
  const p=buildPresentation(profile,scores);p.pages[4].rows[0][2]='编辑后的岗位'
  expect(normalizePresentation(p)).toEqual(p)
  expect(normalizePresentation({...p,pages:p.pages.slice(1)})).toBeNull()
  p.pages[1].rows[0][2]='101'
  expect(normalizePresentation(p)).toBeNull()
 })
})
