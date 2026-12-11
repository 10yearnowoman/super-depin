import { deliverCareer } from './deliver.mjs'
import { buildCareerReport } from './report.mjs'

const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
const report = buildCareerReport(input)
if (input.includeScript) {
  report.script = deliverCareer({ ...input.profile, scores: input.result.scores, duration: '30' }).recommended_reply
}
process.stdout.write(JSON.stringify(report))
