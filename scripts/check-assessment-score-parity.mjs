import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import questionBank from '../shared/assessment/question-bank.mjs'
import { scoreAssessment } from '../shared/assessment/scoring.mjs'

const sourceBank = JSON.parse(fs.readFileSync(new URL('../assessment/student-source/questions.server.json', import.meta.url), 'utf8'))
if (JSON.stringify(sourceBank) !== JSON.stringify(questionBank)) {
  throw new Error('question-bank.mjs drifted from questions.server.json; run node scripts/build-question-bank.mjs')
}
import { accessCodeDigest, makeAccessCode } from '../shared/assessment/store.mjs'

const root = new URL('..', import.meta.url)
const questions = questionBank.questions
const fixtures = Array.from({ length: 32 }, (_, seed) => {
  let state = 0x6d2b79f5 ^ (seed + 1)
  return Object.fromEntries(questions.map((question, index) => {
    state = Math.imul(state ^ (state >>> 15), state | 1)
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61)
    const answer = ((state ^ (state >>> 14) ^ index) >>> 0) % 5 + 1
    return [question.id, answer]
  }))
})
const submissionId = '7f0b9426a2c34725a7a9d3d58ba1120c'
const secret = 'assessment-parity-test-secret-only'
const pythonSource = String.raw`
import sys, json, hmac, hashlib
sys.path.insert(0, 'assessment/backend-source')
from questions import score
alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
sid='7f0b9426a2c34725a7a9d3d58ba1120c'
secret=b'assessment-parity-test-secret-only'
seed=hmac.new(secret,b'depin-access-code-v1:'+sid.encode('ascii'),hashlib.sha256).digest()
number=int.from_bytes(seed[:13],'big')>>4
digits=''.join(alphabet[(number>>(5*i))&31] for i in range(19,-1,-1))
code='DP-'+'-'.join(digits[i:i+4] for i in range(0,20,4))
digest=hmac.new(secret,b'depin-access-index-v1:'+code.replace('-','').upper().encode('ascii'),hashlib.sha256).hexdigest()
fixtures=json.load(sys.stdin)
print(json.dumps({'scores':[score(item) for item in fixtures],'code':code,'digest':digest},ensure_ascii=False,separators=(',',':')))
`

const candidates = process.env.PYTHON ? [process.env.PYTHON] : (process.platform === 'win32' ? ['py', 'python'] : ['python3', 'python'])
let pythonResult
for (const command of candidates) {
  const args = command === 'py' ? ['-3', '-c', pythonSource] : ['-c', pythonSource]
  const result = spawnSync(command, args, { cwd: root, input: JSON.stringify(fixtures), encoding: 'utf8', maxBuffer: 1024 * 1024 })
  if (!result.error && result.status === 0) { pythonResult = JSON.parse(result.stdout); break }
}
if (!pythonResult) throw new Error('Python runtime unavailable; set PYTHON to the Python executable used by the FastAPI project.')

for (let index = 0; index < fixtures.length; index += 1) {
  if (JSON.stringify(scoreAssessment(fixtures[index])) !== JSON.stringify(pythonResult.scores[index])) {
    throw new Error(`score_parity_failed_fixture_${index + 1}`)
  }
}
const jsCode = await makeAccessCode(submissionId, secret)
const jsDigest = await accessCodeDigest(jsCode, secret)
if (jsCode !== pythonResult.code || jsDigest !== pythonResult.digest) throw new Error('access_code_parity_failed')
console.log(`Score parity passed: ${fixtures.length} answer sets; access-code issue and digest match the Python P0 implementation.`)
