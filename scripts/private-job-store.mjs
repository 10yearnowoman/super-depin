import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { salePrice, startWindow } from '../shared/sales.mjs'
import { adaptSource, adaptTemplates } from './source-jobs.mjs'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
export const inputNames=['得聘_Agent1.1_销售匹配与岗位知识库规范_更正版.md','得聘_双岗位池_Agent1.1_价格到岗定稿.jsonl','得聘_传媒岗位JD行业参考模板.json']
const privateRoot=path.join(root,'_local_inputs'), prepared=path.join(privateRoot,'_prepared')
export function prepareJob(row,line) {
 const fail=()=>{throw new Error(`第${line}条记录不符合标准结构或有未确认字段；暂停整批导入`)}
 if(!row||!['all','media'].includes(row.pool)||!['ordinary_internship','research','combined','special'].includes(row.category))fail()
 for(const key of ['id','company','title','industry','project','source'])if(typeof row[key]!=='string'||!row[key].trim()||row[key].length>1000||/[\r\n]/.test(row[key]))fail()
 if(!/^[A-Za-z0-9_.:-]{1,160}$/.test(row.id))fail()
 if(!['线上PTA','远程人事实习','实地人事实习','特殊项目','待核验'].includes(row.mode))fail()
 for(const key of ['majors','grades','locations'])if(!Array.isArray(row[key])||row[key].some(v=>typeof v!=='string'||v.length>300))fail()
 if(row.duration_months!==null && !(typeof row.duration_months==='number'&&row.duration_months>0&&row.duration_months<=36))fail()
 if(!['available','paused','unverified'].includes(row.status)||typeof row.requirements_verified!=='boolean')fail()
 if(row.confirmed_start_date)startWindow('',row.confirmed_start_date)
 if(row.requirements_verified && (row.jd_evidence_type!=='specific_company'||!row.requirement_source||!row.requirement_verified_at))fail()
 if(row.quote_authorized===true && (!row.requirements_verified||!row.requirement_source))fail()
 const price=row.quote_authorized===true?salePrice(row):null
 return {id:row.id,source_record_id:row.source_record_id||row.id,pool:row.pool,company:row.company,title:row.title,industry:row.industry,project:row.project,source:row.source,category:row.category,mode:row.mode,majors:row.majors,grades:row.grades,locations:row.locations,duration_months:row.duration_months,duration_text:row.duration_text||'',status:row.status,quota_status:row.quota_status||'unverified',quota_asserted_at:row.quota_asserted_at||null,requirements_verified:row.requirements_verified,confirmed_start_date:row.confirmed_start_date||null,customer_price:price,price_status:price===null?'unconfirmed':'confirmed_customer_price',suggested_customer_price:Number.isFinite(row.suggested_customer_price)?row.suggested_customer_price:null,quote_authorized:row.quote_authorized===true,jd_evidence_type:row.jd_evidence_type||'unverified',jd_template_category:row.jd_template_category||null,requirement_source:row.requirement_source||null,requirement_verified_at:row.requirement_verified_at||null,specific_project_review_status:row.specific_project_review_status||'pending_review',applicant_requirement_reference:row.applicant_requirement_reference||''}
}
export async function loadPrivateJobs() {
 if(process.env.JOBS_LOCAL_ENABLED!=='true')return []
 const data=JSON.parse(await fs.readFile(path.join(prepared,'jobs.json'),'utf8'))
 if(!Array.isArray(data))throw new Error('私有岗位文件结构无效')
 const ids=new Set()
 return data.map((row,i)=>{const item=prepareJob(row,i+1);if(ids.has(item.id))throw new Error('私有岗位文件存在重复ID');ids.add(item.id);return item})
}
export async function loadPrivateJD() {
 if(process.env.JOBS_LOCAL_ENABLED!=='true')return []
 const data=JSON.parse(await fs.readFile(path.join(prepared,'jd.json'),'utf8'))
 if(!Array.isArray(data)||data.some(v=>v.evidence_type!=='industry_reference'))throw new Error('行业JD证据类型不正确')
 return data
}
export async function checkInputs() {
 const missing=[]
 for(const name of inputNames)try{await fs.access(path.join(privateRoot,name))}catch{missing.push(name)}
 if(missing.length)throw new Error(`缺少${missing.length}份业务资料：${missing.join('；')}。正式导入暂停。`)
}
export async function prepare(inputPath) {
 await checkInputs()
 const abs=inputPath?path.resolve(inputPath):path.join(privateRoot,inputNames[1]),relative=path.relative(privateRoot,abs)
 if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error('输入必须位于私有输入目录内')
 const lines=(await fs.readFile(abs,'utf8')).replace(/^\uFEFF/,'').split(/\r?\n/).filter(v=>v.trim())
 const jobs=[],ids=new Set()
 for(let i=0;i<lines.length;i++) {
  let row;try{row=JSON.parse(lines[i])}catch{throw new Error(`源记录${i+1}JSON无效，整批导入暂停`)}
  const normalized=inputPath?[prepareJob(row,i+1)]:adaptSource(row,i+1).map(v=>prepareJob(v,i+1))
  for(const job of normalized){if(ids.has(job.id))throw new Error(`源记录${i+1}ID重复，整批导入暂停`);ids.add(job.id);jobs.push(job)}
 }
 const templates=adaptTemplates(JSON.parse(await fs.readFile(path.join(privateRoot,inputNames[2]),'utf8')))
 const summary={source_records:lines.length,prepared_records:jobs.length,all:jobs.filter(j=>j.pool==='all').length,media:jobs.filter(j=>j.pool==='media').length,special_manual_review:jobs.filter(j=>j.category==='special').length,industry_templates:templates.length,formally_verified_jobs:jobs.filter(j=>j.requirements_verified).length,quote_authorized_jobs:jobs.filter(j=>j.quote_authorized).length}
 await fs.mkdir(prepared,{recursive:true})
 // Validate the entire batch before replacing each private artifact; no public outputs.
 for(const [file,value]of [['jobs.json',jobs],['jd.json',templates],['import-summary.json',summary]]){
  const tmp=path.join(prepared,`${file}.pending`);await fs.writeFile(tmp,JSON.stringify(value),{encoding:'utf8',flag:'wx'});await fs.rename(tmp,path.join(prepared,file))
 }
 return summary
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))try{
 if(process.argv[2]==='--import')console.log(JSON.stringify(await prepare()))
 else if(process.argv[2]==='--prepare')console.log(JSON.stringify(await prepare(process.argv[3])))
 else{await checkInputs();console.log('三份指定资料存在；正式导入请使用 --import')}
}catch(error){console.error(error.message);process.exitCode=2}
