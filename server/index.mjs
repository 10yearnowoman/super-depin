import { advisorInput, advisorInstruction, planningService } from '../shared/advisor-context.mjs'
import { readBundles } from '../scripts/knowledge-source.mjs'
import { handleDelivery } from './delivery.mjs'
import { validAgentSession } from './assessment-proxy.mjs'
import {handleLocalCustomer} from './customer-http.mjs'
import './local-env.mjs'
import { salesResult, explainSales } from '../shared/sales.mjs'
import { loadPrivateJobs, loadPrivateJD } from '../scripts/private-job-store.mjs'
import http from 'node:http'
import crypto from 'node:crypto'
import process from 'node:process'
import { requestSchema } from './schemas.mjs'
import { loadKnowledge } from './knowledge.mjs'
import { DeepSeekProvider, MockProvider } from './providers.mjs'
import { handleAgentPreview, handleAssessmentProxy } from './assessment-proxy.mjs'

const {versions} = await readBundles()
const port = Number(process.env.PORT || 8787)
const provider = process.env.DEEPSEEK_API_KEY?.trim() ? new DeepSeekProvider(process.env) : new MockProvider()

let modelConnectionStatus = provider.demoMode ? 'not_configured' : 'unverified'

function json(res, status, payload) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': 'http://localhost:5173' }); res.end(JSON.stringify(payload)) }
function readBody(req) { return new Promise((resolve, reject) => { let body = ''; req.on('data', (chunk) => { body += chunk; if (body.length > 1_000_000) reject(new Error('请求内容过大')); }); req.on('end', () => resolve(body)); req.on('error', reject) }) }

const server = http.createServer(async (req, res) => {
  if (await handleDelivery(req, res, provider)) return
  if (await handleAgentPreview(req, res)) return
  if (await handleLocalCustomer(req,res,provider.demoMode?null:async input=>{const result=await provider.generate({mode:'student_reply',form:{context:input},action:'reanalyze',knowledge:{text:'仅解释已确认的最小上下文，不添加业务事实；仅内部参考'}});return result.recommended_reply})) return
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': 'http://localhost:5173', 'access-control-allow-headers': 'content-type, x-requested-with' }); return res.end() }
  if (await handleAssessmentProxy(req, res)) return
  if (req.method === 'GET' && req.url === '/api/health') {
    try { const jobs = await loadPrivateJobs(); const jd = await loadPrivateJD(); return json(res, 200, {ok:true,knowledge_versions:versions,runtime:'local-node',demo_mode:provider.demoMode,deepseek_configured:!provider.demoMode,model:provider.model || process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash',model_connection_status:modelConnectionStatus,sales_engine:'rules',private_jobs_loaded:jobs.length,industry_templates_loaded:jd.length}) }
    catch { return json(res,503,{ok:false,error:'本地私有资料加载失败，请检查准备产物。'}) }
  }
  if (req.method !== 'POST' || req.url !== '/api/generate') return json(res, 404, { error: '未找到接口' })
  if (!validAgentSession(req, process.env.PREVIEW_ACCESS_CODE)) return json(res,401,{code_required:true,error:'agent_session_required'})
  const requestId = crypto.randomUUID(); const started = Date.now()
  let madeModelCall = false
  try {
    const parsed = requestSchema.parse(JSON.parse(await readBody(req)))
    const knowledge = await loadKnowledge(parsed.mode, parsed.form)
    madeModelCall = parsed.mode === 'career_script' && !provider.demoMode
    let result = parsed.mode === 'career_script' ? await provider.generate({ ...parsed, knowledge }) : salesResult(parsed.mode, parsed.form, await loadPrivateJobs(), parsed.action, parsed.snapshot, await loadPrivateJD())
    if (parsed.mode === 'product_consultation') result = planningService(parsed.form, knowledge, result)
    if (parsed.mode !== 'career_script' && parsed.action === 'reanalyze' && !provider.demoMode) {
      madeModelCall = true
      const instruction = advisorInstruction(parsed.mode, parsed.form, knowledge)
      result = await explainSales(result, async brain => {
        const explained = await provider.generate({mode:parsed.mode,form:advisorInput(parsed.mode, brain, parsed.form.studentMessage),action:'reanalyze',knowledge:{text:instruction}})
        return explained.recommended_reply
      })
    }
    if (madeModelCall) modelConnectionStatus = 'success'
    if (parsed.mode === 'career_script') { result.execution_mode = provider.demoMode ? 'demo' : 'real_model' }
    // 只记录请求编号、模式、结果状态和耗时，不记录输入或完整模型输出。
    console.info(JSON.stringify({ request_id: requestId, mode: parsed.mode, ok: true, duration_ms: Date.now() - started, demo_mode: provider.demoMode }))
    return json(res, 200, { ...result, knowledge_version:versions[parsed.mode], model_call_made:madeModelCall, demo_mode: parsed.mode === 'career_script' ? provider.demoMode : false, request_id: requestId })
  } catch (error) {
    if (madeModelCall) modelConnectionStatus = 'failed'
    console.error(JSON.stringify({ request_id: requestId, ok: false, duration_ms: Date.now() - started, error_type: error?.name || 'Error' }))
    return json(res, 400, { error: error instanceof Error ? error.message : '请求失败', request_id: requestId })
  }
})

server.listen(port, '127.0.0.1', () => console.log(`求职老师 API 已启动：http://127.0.0.1:${port}（${provider.demoMode ? 'Mock 演示模式' : 'DeepSeekProvider'}）`))
