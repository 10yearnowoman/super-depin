import {Cipher} from '../../shared/crm/crypto.mjs'
import {CustomerStore} from '../../shared/crm/store.mjs'
import {handleCustomerRequest} from '../../shared/crm/http.mjs'
import {generateAgent} from './agent-engine'
import type {Env} from '../types'
export async function customerRoute(request:Request,env:Env):Promise<Response>{
 if(!env.CRM_DB||!env.CUSTOMER_DATA_KEYS||!env.CUSTOMER_ACTIVE_KEY_ID||!env.CUSTOMER_RETENTION_DAYS)return (await handleCustomerRequest(request,null))!
 try{
  const cipher=new Cipher(JSON.parse(env.CUSTOMER_DATA_KEYS),env.CUSTOMER_ACTIVE_KEY_ID)
  const store=new CustomerStore(env.CRM_DB,cipher,{retentionDays:Number(env.CUSTOMER_RETENTION_DAYS)})
  const runtime={store,localDemo:false,identityScope:env.WECOM_IDENTITY_SCOPE||'self-built',wecom:{corpId:env.WECOM_CORP_ID,agentId:env.WECOM_AGENT_ID,appSecret:env.WECOM_APP_SECRET,contactSecret:env.WECOM_CONTACT_SECRET,origin:env.WECOM_SIDEBAR_ORIGIN},assessment:{db:env.CRM_DB,cipher,accessCodeSecret:env.ASSESSMENT_ACCESS_CODE_SECRET},modelExplanation:env.DEEPSEEK_API_KEY?async(input:unknown)=>{const result=await generateAgent('student_reply',{context:input},'reanalyze',undefined,env,'仅解释已给定的最小销售上下文，不改变规则判断，不添加未确认事实；输出仅供内部参考');return String(result.result.recommended_reply)}:null}
  return (await handleCustomerRequest(request,runtime))!
 }catch{return new Response('{"error":"customer_runtime_configuration_error"}',{status:503,headers:{'content-type':'application/json','cache-control':'no-store'}})}
}
