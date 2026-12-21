import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {sqliteD1} from './sqlite-d1.mjs'
import {Cipher} from '../shared/crm/crypto.mjs'
import {CustomerStore} from '../shared/crm/store.mjs'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
export const demoAdmin={corp_id:'demo-corp',user_id:'demo-admin'}
export async function seedDemo(store){
 await store.stmt('INSERT OR IGNORE INTO crm_employees VALUES(?,?,?,1)',demoAdmin.corp_id,demoAdmin.user_id,'admin').run()
 await store.provisionEmployee(demoAdmin,'demo-owner');await store.provisionEmployee(demoAdmin,'demo-other')
 const customers={}
 for(const [label,external,role]of [['studentA','demo-external-a','student'],['studentB','demo-external-b','student'],['parent','demo-external-parent','parent']]){const id=await store.createCustomer(demoAdmin,{external_userid:external,customer_role:role,owner_user_id:'demo-owner'});const conv=await store.conversation({corp_id:demoAdmin.corp_id,user_id:'demo-owner'},id);customers[label]={customer_id:id,conversation_id:conv.conversation_id,external_userid:external};const state=await store.consentState(demoAdmin.corp_id,conv.conversation_id);if(!state.effective_from)await store.consent(demoAdmin,id,conv.conversation_id,{employee_notified:true,employee_consented:true,external_notified:true,external_consented:true,model_allowed:true,effective_from:'2026-01-01T00:00:00.000Z'})}
 await store.family(demoAdmin,customers.parent.customer_id,customers.studentA.customer_id,'仅虚构演示的明确关系，不共享聊天')
 const now=new Date(store.clock()).getTime()
 const rows=[{key:'studentA',seq:1,msg:'demo-a-first',text:'学校：虚构甲大学；年级：大二；专业：新闻；到岗时间：2026-11-01。'},{key:'studentB',seq:2,msg:'demo-b-first',text:'学校：虚构乙大学；年级：大三；专业：计算机。'},{key:'parent',seq:3,msg:'demo-parent-first',text:'我是虚构家长，希望孩子尽快就业，我愿意付款。'}].map(x=>({...customers[x.key],archive_seq:x.seq,message_id:x.msg,sender_id:customers[x.key].external_userid,sender_role:'customer',message_type:'text',content:x.text,sent_at:new Date(now-(10-x.seq)*60000).toISOString()}))
 await store.ingest(demoAdmin.corp_id,'mock_archive',rows,3)
 for(const value of Object.values(customers))await store.extractExplicitFacts(demoAdmin,value.customer_id,value.conversation_id)
 return customers
}
let ready
export async function localCustomerRuntime(){
 if(process.env.CUSTOMER_LOCAL_DEMO_ENABLED!=='true')return null
 if(!ready)ready=(async()=>{const dir=path.join(root,'_local_inputs','_customer_demo');await fs.mkdir(dir,{recursive:true});const keyFile=path.join(dir,'key.json');let keys;try{keys=JSON.parse(await fs.readFile(keyFile,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;keys={active:'local-demo-v1',keys:{'local-demo-v1':Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')}};await fs.writeFile(keyFile,JSON.stringify(keys),{flag:'wx',mode:0o600})}const db=sqliteD1(path.join(dir,'crm-demo.sqlite'));const hasConversations=db.raw.prepare("SELECT name FROM sqlite_master WHERE name='crm_conversations'").get();if(hasConversations&&!db.raw.prepare('PRAGMA table_info(crm_conversations)').all().some(c=>c.name==='employee_user_id')){db.raw.exec("ALTER TABLE crm_conversations ADD COLUMN employee_user_id TEXT NOT NULL DEFAULT 'demo-owner'");db.raw.exec("ALTER TABLE crm_archive_consent ADD COLUMN employee_user_id TEXT NOT NULL DEFAULT 'demo-owner'")}db.raw.exec(await fs.readFile(path.join(root,'database','002_customer_context.sql'),'utf8'));const store=new CustomerStore(db,new Cipher(keys.keys,keys.active));const contacts=await seedDemo(store);return {store,contacts,localDemo:true,corpId:demoAdmin.corp_id}})()
 return ready
}
export async function demoFollowup(runtime){const c=runtime.contacts.studentA;await runtime.store.ingest(demoAdmin.corp_id,'mock_archive',[{...c,message_id:'demo-a-followup',archive_seq:4,sender_id:c.external_userid,sender_role:'customer',message_type:'text',sent_at:runtime.store.clock(),content:'我又来咨询了，到岗时间改为2026-12-01。'}],4);await runtime.store.extractExplicitFacts(demoAdmin,c.customer_id,c.conversation_id)}
