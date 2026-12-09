import {CrmError} from './store.mjs'
import {oauthStart,oauthCallback,sdkConfig,verifyFollower,wecomReady} from './wecom.mjs'
import {analyzeCustomer} from './analyze.mjs'
import {searchJobs} from '../sales.mjs'
import {AssessmentError,resolveAssessment as resolveStoredAssessment} from '../assessment/store.mjs'
const cookie=(request,name)=>request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||''
function json(status,data,headers={}){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff',...headers}})}
function cookieValue(name,value,local=false,age=7200){return `${name}=${value}; HttpOnly; SameSite=${name==='crm_oauth_state'?'Lax':'Strict'}; Path=/; Max-Age=${age}${local?'':'; Secure'}`}
async function bodyOf(request){const text=await request.text();if(text.length>64000)throw new CrmError('request_too_large',413);try{return JSON.parse(text)}catch{throw new CrmError('invalid_json')}}
async function resolveAssessment(runtime,p,request){
 if(runtime.localDemo)throw new CrmError('local_demo_only',403)
 await runtime.store.employee(p)
 const body=await bodyOf(request)
 if(typeof body.access_code!=='string'||!body.access_code.trim()||body.access_code.length>64)throw new CrmError('invalid_access_code')
 const config=runtime.assessment
 if(!config?.db||!config.cipher||!config.accessCodeSecret)throw new CrmError('assessment_service_unavailable',503)
 try{return json(200,await resolveStoredAssessment(config.db,config.cipher,config.accessCodeSecret,body.access_code,p))}
 catch(error){if(error instanceof AssessmentError)throw new CrmError(error.code,error.status);throw new CrmError('assessment_service_unavailable',503)}
}
export async function handleCustomerRequest(request,runtime){
 const url=new URL(request.url),path=url.pathname,method=request.method
 if(!path.startsWith('/api/customer/')&&!path.startsWith('/api/wecom/'))return null
 try{
  if(path==='/api/customer/runtime')return json(200,{local_demo_available:!!runtime?.localDemo,persistence_configured:!!runtime?.store,wecom_configured:wecomReady(runtime?.wecom),archive_mode:runtime?.localDemo?'mock_fictional_only':'not_connected',oauth_start:'/api/wecom/oauth/start'})
  if(!runtime?.store)throw new CrmError('customer_database_and_encryption_configuration_required',503)
  if(!['GET','POST'].includes(method))throw new CrmError('method_not_allowed',405)
  const origin=request.headers.get('origin'),allowed=runtime.localDemo?['http://127.0.0.1:5173','http://localhost:5173']: [runtime.wecom?.origin]
  if((method==='POST'&&!origin)||(origin&&!allowed.includes(origin)))throw new CrmError('origin_not_allowed',403)
  if(path==='/api/wecom/oauth/start'&&method==='GET'){const start=await oauthStart(runtime);return new Response(null,{status:302,headers:{location:start.url,'cache-control':'no-store','set-cookie':cookieValue('crm_oauth_state',start.state,false,600),'referrer-policy':'no-referrer'}})}
  if(path==='/api/wecom/callback'&&method==='GET'){const session=await oauthCallback(runtime,url.searchParams.get('code'),url.searchParams.get('state'),cookie(request,'crm_oauth_state'));const headers=new Headers({location:'/wecom/sidebar','cache-control':'no-store','referrer-policy':'no-referrer'});headers.append('set-cookie',cookieValue('crm_session',session));headers.append('set-cookie',cookieValue('crm_oauth_state','',false,0));return new Response(null,{status:302,headers})}
  if(path==='/api/customer/demo/session'&&method==='POST'){
   if(!runtime.localDemo||!['127.0.0.1','localhost'].includes(url.hostname))throw new CrmError('local_demo_only',403)
   const body=await bodyOf(request);if(!['owner','other'].includes(body.employee))throw new CrmError('unknown_demo_employee');const p={corp_id:'demo-corp',user_id:body.employee==='owner'?'demo-owner':'demo-other'};const id=await runtime.store.createSession(p,'local_mock');return json(200,{mode:'local_mock',fictional_only:true},{'set-cookie':cookieValue('crm_session',id,true)})
  }
  const p=await runtime.store.session(cookie(request,'crm_session'));if(!p)throw new CrmError('authentication_required',401)
  if(!runtime.localDemo&&p.auth_mode!=='wecom_oauth')throw new CrmError('employee_oauth_required',401)
  if(path==='/api/customer/me'&&method==='GET')return json(200,{corp_id:p.corp_id,user_id:p.user_id,auth_mode:p.auth_mode})
  if(path==='/api/customer/assessment/resolve'&&method==='POST')return await resolveAssessment(runtime,p,request)
  if(path==='/api/wecom/sdk-config'&&method==='GET')return json(200,await sdkConfig(runtime,url.searchParams.get('url')))
  if(path==='/api/customer/demo/contacts'&&method==='GET'){if(!runtime.localDemo)throw new CrmError('local_demo_only',403);return json(200,{contacts:Object.entries(runtime.contacts).map(([name,c])=>({label:{studentA:'虚构学生A',studentB:'虚构学生B',parent:'虚构家长'}[name],external_userid:c.external_userid}))})}
  if(path==='/api/customer/resolve'&&method==='POST'){const body=await bodyOf(request);if(typeof body.external_userid!=='string'||body.external_userid.length>256)throw new CrmError('invalid_customer_identity');if(!runtime.localDemo)await verifyFollower(runtime,p,body.external_userid);const id=await runtime.store.resolve(p,body.external_userid,runtime.identityScope||'self-built');return json(200,await runtime.store.profile(p,id))}
  if(path==='/api/customer/profile'&&method==='GET')return json(200,await runtime.store.profile(p,url.searchParams.get('customer_id')))
  if(path==='/api/customer/analyze'&&method==='POST'){const body=await bodyOf(request);if(body.use_model===true&&!runtime.modelExplanation)throw new CrmError('model_not_configured',503);const result=await analyzeCustomer(runtime.store,p,body.customer_id,body.conversation_id,{channel:body.channel||'校园地推',jobs:runtime.loadJobs?await runtime.loadJobs():[],jd:runtime.loadJD?await runtime.loadJD():[],modelExplanation:body.use_model===true?runtime.modelExplanation:null});if(body.use_model===true&&!runtime.modelExplanation)throw new CrmError('model_not_configured',503);return json(200,result)}
  if(path==='/api/customer/facts'&&method==='POST'){const b=await bodyOf(request);const fact_id=await runtime.store.fact(p,b.customer_id,{field:b.field,value:b.value,source_message_id:b.source_message_id,confirmed_status:'confirmed',origin:'staff_confirmed'});return json(200,{fact_id})}
  if(path==='/api/customer/notes'&&method==='GET')return json(200,{notes:await runtime.store.notes(p,url.searchParams.get('customer_id'))})
  if(path==='/api/customer/notes'&&method==='POST'){const b=await bodyOf(request);await runtime.store.note(p,b.customer_id,b.content);return json(200,{stored_as:'manual_note',sent:false})}
  if(path==='/api/customer/jobs'&&method==='POST'){const b=await bodyOf(request);await runtime.store.access(p,b.customer_id);return json(200,{matches:searchJobs(runtime.loadJobs?await runtime.loadJobs():[],b.query||{})})}
  if(path==='/api/customer/materials'&&method==='GET'){await runtime.store.access(p,url.searchParams.get('customer_id'));return json(200,{items:runtime.materials||[],state:runtime.materials?.length?'approved_materials':'no_approved_materials_configured'})}
  if(path==='/api/customer/demo/followup'&&method==='POST'){if(!runtime.localDemo)throw new CrmError('local_demo_only',403);await runtime.store.access(p,runtime.contacts.studentA.customer_id);await runtime.followup();return json(200,{fictional_only:true,step:'second_consultation_ingested'})}
  return json(404,{error:'route_not_found'})
 }catch(error){const status=error instanceof CrmError?error.status:500;return json(status,{error:error instanceof CrmError?error.code:'customer_request_failed'})}
}
