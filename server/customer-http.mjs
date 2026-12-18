import {localCustomerRuntime,demoFollowup} from './customer-local.mjs'
import {handleCustomerRequest} from '../shared/crm/http.mjs'
import {loadPrivateJobs,loadPrivateJD} from '../scripts/private-job-store.mjs'
export async function handleLocalCustomer(req,res,modelExplanation=null){
 if(!req.url.startsWith('/api/customer/')&&!req.url.startsWith('/api/wecom/'))return false
 try {
  const runtime=await localCustomerRuntime();if(runtime){runtime.followup=()=>demoFollowup(runtime);runtime.loadJobs=loadPrivateJobs;runtime.loadJD=loadPrivateJD;runtime.modelExplanation=modelExplanation}
  const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>64000){res.writeHead(413,{'content-type':'application/json'});res.end('{"error":"request_too_large"}');return true}chunks.push(chunk)}
  const headers=new Headers();for(const [key,value]of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(','):value)
  const request=new Request(`http://${req.headers.host}${req.url}`,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks).toString('utf8')}:{})})
  const response=await handleCustomerRequest(request,runtime);res.statusCode=response.status;response.headers.forEach((value,key)=>{if(key!=='set-cookie')res.setHeader(key,value)});const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('set-cookie',cookies);res.end(await response.text());return true
 }catch{res.writeHead(503,{'content-type':'application/json','cache-control':'no-store'});res.end('{"error":"local_customer_runtime_unavailable"}');return true}
}
