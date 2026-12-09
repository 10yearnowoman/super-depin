import {afterEach,beforeEach,it,expect,vi} from 'vitest'
import fs from 'node:fs'
import {sqliteD1} from './sqlite-d1.mjs'
import {Cipher} from '../shared/crm/crypto.mjs'
import {CustomerStore} from '../shared/crm/store.mjs'
import {handleCustomerRequest} from '../shared/crm/http.mjs'
import {submitAssessment} from '../shared/assessment/store.mjs'
import {oauthCallback,sdkConfig} from '../shared/crm/wecom.mjs'
import {seedDemo} from './customer-local.mjs'
let db,store,runtime
const origin='http://127.0.0.1:5173'
const request=(path,body,cookie)=>new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,...(body!==undefined?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})})
beforeEach(async()=>{const schema=fs.readFileSync(new URL('../database/002_customer_context.sql',import.meta.url),'utf8')+'\n'+fs.readFileSync(new URL('../database/003_assessment.sql',import.meta.url),'utf8');db=sqliteD1(':memory:',schema);store=new CustomerStore(db,new Cipher({t:Buffer.from(new Uint8Array(32).fill(5)).toString('base64')},'t'));runtime={store,localDemo:true,contacts:await seedDemo(store)}})
afterEach(()=>{db.close();vi.unstubAllGlobals()})
it('requires authentication and does not trust a frontend employee ID or external ID',async()=>{const response=await handleCustomerRequest(request('/api/customer/resolve',{external_userid:'demo-external-a',user_id:'demo-owner'}),runtime);expect(response.status).toBe(401);expect(await response.text()).not.toContain('虚构甲大学')})
it('uses a session for owner access, denies unauthorized staff and cross-origin writes',async()=>{const login=await handleCustomerRequest(request('/api/customer/demo/session',{employee:'other'}),runtime);const cookie=login.headers.get('set-cookie').split(';')[0];const denied=await handleCustomerRequest(request('/api/customer/resolve',{external_userid:'demo-external-a'},cookie),runtime);expect(denied.status).toBe(403);const evil=new Request(origin+'/api/customer/demo/session',{method:'POST',headers:{origin:'https://evil.invalid'},body:JSON.stringify({employee:'owner'})});expect((await handleCustomerRequest(evil,runtime)).status).toBe(403)})
it('does not expose local mock sign-in in the production adapter',async()=>{expect((await handleCustomerRequest(request('/api/customer/demo/session',{employee:'owner'}),{...runtime,localDemo:false})).status).toBe(403)})
it('rejects missing and replayed OAuth state',async()=>{const config={...runtime,wecom:{corpId:'demo-corp',agentId:'1001',appSecret:'fictional-test-only',origin:'https://demo.invalid'}};await expect(oauthCallback(config,'fake','bad','other')).rejects.toMatchObject({status:401});await expect(oauthCallback(config,'fake','gone','gone')).rejects.toMatchObject({status:401})})
it('signs only the exact registered sidebar origin after authentication',async()=>{await expect(sdkConfig({...runtime,wecom:{corpId:'demo-corp',agentId:'1001',appSecret:'fictional-test-only',origin:'https://demo.invalid'}},'https://evil.invalid/wecom/sidebar')).rejects.toMatchObject({status:403})})
it('resolves encrypted D1 assessment data only for an authenticated active employee',async()=>{
 const accessSecret='assessment-test-secret-only'
 const payload={submission_key:'b735d3d8-a1ae-4a57-9de3-08324a1d30d1',instrument_version:'depin-standard-104-v1.0',profile:{name:'虚构测试学生',school:'虚构测试学校',major:'测试专业',grade:'测试年级',city:'',direction:'',experience:'',question:''},answers:Object.fromEntries(Array.from({length:104},(_,i)=>[`${i<30?'R':i<80?'B':'V'}${String(i<30?i+1:i<80?i-29:i-79).padStart(3,'0')}`,3])),consent:true}
 const receipt=await submitAssessment(db,store.cipher,accessSecret,payload)
 const session=await store.createSession({corp_id:'demo-corp',user_id:'demo-owner'},'wecom_oauth')
 const employeeRuntime={...runtime,localDemo:false,wecom:{origin},assessment:{db,cipher:store.cipher,accessCodeSecret:accessSecret}}
 const response=await handleCustomerRequest(request('/api/customer/assessment/resolve',{access_code:receipt.access_code},`crm_session=${session}`),employeeRuntime)
 expect(response.status).toBe(200)
 const result=await response.json()
 expect(result.profile).toEqual(payload.profile)
 expect(result.answers).toEqual(payload.answers)
 expect(Object.values(result.result.scores).reduce((sum,part)=>sum+Object.keys(part).length,0)).toBe(19)
 expect(result).not.toHaveProperty('student_id')
 expect(result).not.toHaveProperty('submission_id')
 expect(JSON.stringify(result)).not.toContain(accessSecret)
})
it('does not resolve assessment data without employee auth or from a local demo session',async()=>{
 const accessSecret='assessment-test-secret-only'
 const payload={submission_key:'f735d3d8-a1ae-4a57-9de3-08324a1d30d1',instrument_version:'depin-standard-104-v1.0',profile:{name:'虚构测试学生',school:'虚构测试学校',major:'测试专业',grade:'测试年级',city:'',direction:'',experience:'',question:''},answers:Object.fromEntries(Array.from({length:104},(_,i)=>[`${i<30?'R':i<80?'B':'V'}${String(i<30?i+1:i<80?i-29:i-79).padStart(3,'0')}`,3])),consent:true}
 const receipt=await submitAssessment(db,store.cipher,accessSecret,payload)
 const production={...runtime,localDemo:false,wecom:{origin},assessment:{db,cipher:store.cipher,accessCodeSecret:accessSecret}}
 expect((await handleCustomerRequest(request('/api/customer/assessment/resolve',{access_code:receipt.access_code}),production)).status).toBe(401)
 const demoLogin=await handleCustomerRequest(request('/api/customer/demo/session',{employee:'owner'}),runtime)
 const cookie=demoLogin.headers.get('set-cookie').split(';')[0]
 expect((await handleCustomerRequest(request('/api/customer/assessment/resolve',{access_code:receipt.access_code},cookie),runtime)).status).toBe(403)
})
