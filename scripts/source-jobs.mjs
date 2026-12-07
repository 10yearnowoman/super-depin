// Server-side source adapter. This module must never be imported by src/ or Functions.
const pools={'全品类池':'all','传媒池':'media'}
const modes={'PTA':'线上PTA','远程人事':'远程人事实习','人事实地':'实地人事实习','传媒专项':'待核验'}
const events=new Set(['央视春晚','北京台春晚','北京国际电影节','大众百花电影节'])
const text=v=>typeof v==='string'?v.replace(/\s+/g,' ').trim():''
export function adaptSource(row,index) {
 const bad=()=>{throw new Error(`源记录${index}字段或业务口径冲突，整批导入暂停`)}
 if(!row||!pools[row.pool]||!modes[row.program_type]||typeof row.job_id!=='string'||!row.company||!row.role)bad()
 if(row.project_status!=='business_confirmed_matching_quota'||row.quota_status!=='available_for_matching_business_confirmed'||row.position_status!=='specific_onboarding_pending_review')bad()
 if(row.quote_allowed!==false || row.provider_authorization_verified!==false || row.last_verified_at!==null)bad()
 if(row.description_evidence!=='job_role_reference_only')bad()
 const media=pools[row.pool]==='media'
 if(media && row.price_status!=='media_raw_quote_role_unconfirmed')bad()
 if(!media && (row.price_status!=='internal_selling_rule_confirmed_2026_10_15'||typeof row.agent_suggested_price!=='number'||row.agent_suggested_price<=0))bad()
 if(!media && row.program_type==='PTA' && row.agent_suggested_price!==24800)bad()
 if(!media && row.program_type!=='PTA' && row.agent_suggested_price<26800)bad()
 if(!Array.isArray(row.seasonal_events)||row.seasonal_events.some(e=>!events.has(e.name)))bad()
 if(!['rolling_year_round','seasonal_event'].includes(row.start_policy))bad()
 if((row.start_policy==='seasonal_event') !== (row.seasonal_events.length>0))bad()
 const special=['远程(适合高中生)','海外岗位'].includes(row.original_source_sheet)
 const duration=text(row.duration), exact=duration.match(/^(\d+(?:\.\d+)?)\s*个?月(?:以上|及以上)?$/)
 const base={id:row.job_id,source_record_id:row.job_id,pool:pools[row.pool],company:text(row.company),title:text(row.role),industry:text(row.sector)||'待分类',project:text(row.company),source:`${text(row.original_source_sheet)}:${row.original_source_row}`,category:special?'special':'ordinary_internship',mode:modes[row.program_type],majors:[],grades:[],locations:text(row.location).split(/[\/、,，;；]/).filter(Boolean),duration_months:exact?Number(exact[1]):null,duration_text:duration,status:'available',quota_status:row.quota_status,quota_asserted_at:row.quota_asserted_at,requirements_verified:false,confirmed_start_date:null,customer_price:null,price_status:'unconfirmed',suggested_customer_price:media||special?null:row.agent_suggested_price,quote_authorized:false,jd_evidence_type:'industry_reference',jd_template_category:row.jd_template_category,requirement_source:null,requirement_verified_at:null,specific_project_review_status:'pending_review',applicant_requirement_reference:text(row.applicant_requirement_source)}
 return row.seasonal_events.length ? row.seasonal_events.map(e=>({...base,id:`${base.id}:${{'央视春晚':'cctv-gala','北京台春晚':'btv-gala','北京国际电影节':'biff','大众百花电影节':'hundred-flowers'}[e.name]}`,project:e.name})) : [base]
}
export function adaptTemplates(doc) {
 if(!doc || doc.verified_specific_employer_jd!==false || !Array.isArray(doc.templates)) throw new Error('行业JD模板证据分级冲突，暂停导入')
 return doc.templates.map((t,i)=>{
  if(!t.category||!t.responsibilities_reference||!t.competency_reference_not_hard_requirements)throw new Error(`行业模板${i+1}缺少必要字段`)
  return {role:t.category,duties:[t.responsibilities_reference],skills:[t.competency_reference_not_hard_requirements],evidence_to_request:t.evidence_to_request,evidence_type:'industry_reference',source:t.public_reference_url || null,verified_at:null}
 })
}
