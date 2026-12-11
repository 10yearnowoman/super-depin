import { fields } from '../../../shared/career-knowledge/fields.mjs'
import { identifyMajor } from '../01-majors/catalog.mjs'
import { industryFor } from '../02-industries/sectors.mjs'

const allRoles = fields.flatMap(field => field.roles)

export function professionalContext({ major, direction, experience, question, answer }) {
  const {subject, code, discipline} = identifyMajor(major)
  const options = new Set()
  const matches = new Set()
  for (const part of [answer, experience, direction, question]) {
    if (typeof part !== 'string' || !part.trim()) continue
    for (const role of allRoles) {
      if (part.includes(role.title)) options.add(role)
    }
    for (const field of fields) {
      if (!field.match.test(part) || matches.has(field)) continue
      matches.add(field)
      if (!field.roles.some(role => options.has(role))) options.add(field.roles[0])
    }
  }
  if (discipline && !discipline.roles.some(role => options.has(role))) options.add(discipline.roles[0])
  for (const field of [discipline, ...matches]) {
    field?.roles.forEach(role => options.add(role))
  }
  const roles = [...options].slice(0, 3)
  const field = discipline?.name ?? [...matches][0]?.name
  return {subject, code, field, industry:industryFor(field), roles}
}
