import { fields } from '../../../shared/career-knowledge/fields.mjs'
import { majors } from '../../../shared/career-knowledge/majors.mjs'

const catalog = new Map(majors.map(([code, name]) => [name, code]))
const byCode = new Map(majors)
// Catalog categories disambiguate names such as 机械设计、电子商务 and 生物统计学.
const categories = [
  ['计算机', /^(0809)/], ['经济', /^02/], ['工商', /^12/], ['新闻', /^0503/],
  ['中文', /^050[12]/], ['法学', /^0301/], ['教育', /^0401/],
  ['机械', /^080[128]/], ['电子', /^080[367]/], ['生物', /^(0710|0830|10)/],
  ['化工', /^(0703|0804|0813)/], ['土木', /^08(1[012]|28)/], ['艺术', /^13/],
  ['数学', /^07(01|12)/], ['心理', /^(0711|0303)/], ['食品', /^082[57]/], ['农业', /^09/],
]
function disciplineFor(subject, code) {
  const special = /会计|财务管理|审计|税收/.test(subject) ? '会计'
    : /工程造价|工程管理/.test(subject) ? '土木'
    : /电气工程/.test(subject) ? '电子'
    : /产品设计|工业设计/.test(subject) ? '艺术'
    : categories.find(([,re])=>re.test(code))?.[0]
  return fields.find(f=>f.match.test(special || subject))
}

export function identifyMajor(major = '') {
  const degree = major.trim().replace(/[（(].*$/, '')
  const code = catalog.get(degree) || (byCode.has(degree) ? degree : undefined)
  const subject = byCode.get(code) || degree
  return {subject, code, discipline:disciplineFor(subject,code)}
}
