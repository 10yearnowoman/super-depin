import { writerInput, renderReply } from './writer.mjs'
// Shared executable sales policy. No business datasets or model-generated permissions.
export const CHANNELS = ['校园地推', '小红书', '视频号家长']
export const FACTS = ['targetRole','targetCompany','serviceNatureKnown','problemUnderstood','correctiveEvidence','daysPerWeek','need','experience','major','grade','city','mode','duration','availableFrom','applicationIntent','studentParticipation','goalsAligned','valueAcknowledged','objection','outcome']
const labels = {targetCompany:'目标企业',serviceNatureKnown:'已理解付费项目与公开招聘的区别',problemUnderstood:'已理解当前问题',correctiveEvidence:'客户提供的有效反证',daysPerWeek:'每周可参与天数',targetRole:'目标岗位',need:'实际需求',experience:'口述经历或简历证据',major:'专业',grade:'年级',city:'地点',mode:'实习形式',duration:'可参与周期',availableFrom:'可到岗时间',applicationIntent:'申请意愿',studentParticipation:'学生本人参与意愿',goalsAligned:'家长与学生目标一致性',valueAcknowledged:'价值共识',objection:'具体异议',outcome:'人工确认的成交或回流结果'}
export const questions = {serviceNatureKnown:'这是得聘付费项目服务，与企业公开招聘不同，你希望了解这类服务还是公开招聘？',targetRole:'你现在最想了解哪一类岗位？',need:'你最希望这次先解决什么问题？',experience:'可以口述一段相关经历，说明你具体做过什么吗？',major:'你目前读的专业是什么？',grade:'你现在是几年级？',city:'你能在哪个城市参与？',mode:'你能接受哪种实习形式？',duration:'你能连续参与多长时间？',availableFrom:'你最早什么时候可以开始参与？',applicationIntent:'你希望先了解岗位，还是准备申请？',studentParticipation:'孩子本人目前愿意参与求职准备吗？',goalsAligned:'你和孩子希望解决的是同一个目标吗？',valueAcknowledged:'结合已有经历，这个方向是否符合你自己的目标？'}
export function parseContext(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('销售上下文格式错误')
  const channel = input.source_channel ?? '校园地推'
  const role = input.customer_role ?? (channel === '视频号家长' ? '家长' : '学生本人')
  if (!CHANNELS.includes(channel) || !['学生本人','家长'].includes(role)) throw new Error('渠道或客户角色无效')
  const facts = {}
  for (const key of FACTS) {
    const item = input.facts?.[key]
    if (item === undefined) continue
    if (!item || !['string','boolean'].includes(typeof item.value) || typeof item.evidence !== 'string' || !item.evidence.trim() || item.evidence.length > 2000 || String(item.value).length > 2000) throw new Error(`事实 ${key} 必须附有本轮或前文证据`)
    if (typeof item.value === 'string' && !item.value.trim()) continue
    facts[key] = {value: item.value, evidence: item.evidence.trim()}
  }
  const booleanKeys = ['applicationIntent','studentParticipation','goalsAligned','valueAcknowledged','serviceNatureKnown','problemUnderstood']
  for (const key of booleanKeys) if (facts[key] && typeof facts[key].value !== 'boolean') throw new Error(`${key} 必须为已确认的是/否`)
  if (input.view !== undefined && !['all','media'].includes(input.view)) throw new Error('岗位池视图无效')
  if (input.selected_job_id && (typeof input.selected_job_id !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(input.selected_job_id))) throw new Error('岗位ID格式无效')
  return {source_channel:channel, customer_role:role, view:input.view || 'all', selected_job_id:input.selected_job_id || '', facts}
}
export function salePrice(job) {
  if (job.pool === 'media') return job.price_status === 'confirmed_customer_price' && Number.isFinite(job.customer_price) && job.customer_price > 0 ? job.customer_price : null
  if (job.category !== 'ordinary_internship') return null
  if (job.mode === '线上PTA') return 24800
  if (job.price_status === 'confirmed_customer_price' && Number.isFinite(job.customer_price) && job.customer_price > 0 && job.internal_source_price == null) return job.customer_price
  if (job.mode !== '远程人事实习' && job.mode !== '实地人事实习') return null
  if (!Number.isFinite(job.internal_source_price) || job.internal_source_price <= 0) return null
  return job.internal_source_price <= 26000 ? 26800 : job.internal_source_price + 800
}
export function startWindow(project, date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('到岗日期需为 YYYY-MM-DD')
  const d = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== date) throw new Error('到岗日期无效')
  const md = Number(date.slice(5,7)) * 100 + Number(date.slice(8,10))
  if (['央视春晚','北京台春晚'].includes(project)) { const month=Number(date.slice(5,7)); return {start_policy:'seasonal',start_window:'每年10月中旬至次年1月中旬；10月和1月具体边界需项目方确认',in_window:month===10 || month===1 ? null : month===11 || month===12,approximate:true} }
  if (project === '北京国际电影节') return {start_policy:'seasonal',start_window:'每年11月至次年5月底左右',in_window:md >= 1101 || md <= 531,approximate:true}
  if (project === '大众百花电影节') return {start_policy:'seasonal',start_window:'每年4月至9月',in_window:md >= 401 && md <= 930,approximate:false}
  return {start_policy:'rolling',start_window:'全年滚动，具体到岗日期需确认',in_window:true,approximate:false}
}
const includes = (value, query) => String(value ?? '').toLowerCase().includes(String(query ?? '').toLowerCase())
export function searchJobs(jobs, query = {}, today = new Date().toISOString().slice(0,10)) {
  if (query.view && !['all','media'].includes(query.view)) throw new Error('岗位检索视图无效')
  const result = []
  for (const job of jobs) {
    if (query.view === 'media' && job.pool !== 'media') continue
    if (query.status && query.status !== job.status) continue
    if (query.project && !includes(job.project,query.project)) continue
    if (query.start_policy && startWindow(job.project,query.availableFrom || today).start_policy !== query.start_policy) continue
    if (query.company && !includes(job.company,query.company)) continue
    if (query.role && !includes(job.title,query.role)) continue
    if (query.industry && !includes(job.industry,query.industry)) continue
    const reasons = [], blockers = [], unknown = []
    for (const [q, field, label] of [['major','majors','专业'],['grade','grades','年级'],['city','locations','地点'],['mode','modes','形式']]) {
      const allowed = field === 'modes' ? (job.mode === '待核验' ? [] : [job.mode]) : job[field]
      if (!query[q]) {unknown.push(`待提供${label}`); continue}
      if (!Array.isArray(allowed) || !allowed.length) unknown.push(`${label}要求待项目方核验`)
      else if (allowed.some(v=>v==='不限'||includes(query[q],v)||includes(v,query[q]))) reasons.push(`${label}与记录相符`)
      else blockers.push(`${label}不符合记录条件`)
    }
    if (!query.duration_months) unknown.push('待提供可参与周期')
    else if (!job.duration_months) unknown.push('项目周期待核验')
    else if (query.duration_months < job.duration_months) blockers.push('可参与周期不足')
    else reasons.push('可参与周期满足记录要求')
    const window = startWindow(job.project, query.availableFrom || today)
    if (!query.availableFrom) unknown.push('待提供可到岗时间')
    else if (window.in_window === null) unknown.push('季节边界月份，具体参与日期需核实')
    else if (!window.in_window) blockers.push('可到岗时间不在项目参与窗口')
    else reasons.push('意向到岗时间位于项目窗口，非到岗承诺')
    if (window.approximate) unknown.push('季节窗口边界为近似值，需项目方核实')
    if (job.category !== 'ordinary_internship') unknown.push('专项或特殊项目，需人工单独核验，不自动推荐给普通大学生')
    if (job.status !== 'available') blockers.push('项目当前状态未确认可对接')
    const requirementsVerified = job.requirements_verified && job.jd_evidence_type === 'specific_company' && !!job.requirement_source && !!job.requirement_verified_at
    if (!requirementsVerified) unknown.push('特定企业申请要求尚未核验')
    if (!job.confirmed_start_date) unknown.push('具体到岗日期尚未确认')
    const price = job.quote_authorized === true ? salePrice(job) : null
    if (price === null) unknown.push(job.pool === 'media' ? '传媒价格性质未确认，禁止使用原表价格报价' : '对客价格待确认')
    result.push({job_id:job.id,title:job.title,company:job.company,source:job.source,project:job.project,fit_reasons:reasons,disqualifiers:blockers,pending_confirmation:unknown,next_verification_question:unknown[0] ? `请核实：${unknown[0]}。` : '请项目方确认审核及实际到岗安排。',eligible:job.category === 'ordinary_internship' && window.in_window === true && blockers.length===0 && !!requirementsVerified && ['major','grade','city','mode','duration_months','availableFrom'].every(k=>!!query[k]),...window,confirmed_start_date:job.confirmed_start_date || null,customer_price:price,price_confirmed:price!==null,last_verified_at:job.requirement_verified_at||null,jd_evidence_type:job.jd_evidence_type || 'unverified'})
  }
  return result.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||a.disqualifiers.length-b.disqualifiers.length||a.job_id.localeCompare(b.job_id)).slice(0,20)
}
export function lookupJD(entries, role) {
  if (!role) return []
  const aliases={ '编导':['编导','制片','策划'], '影像':['影像','拍摄','摄像','摄影','后期','剪辑'], '采编':['采编','记者','编辑'], '新媒体':['新媒体','运营','内容'], '品牌':['品牌','营销','公关'], '影展':['影展','活动','执行','展映'], '播音':['播音','主持'] }
  return entries.filter(e=>includes(e.role,role) || Object.values(aliases).some(terms=>terms.some(t=>includes(e.role,t)) && terms.some(t=>includes(role,t)))).map(e=>({role:e.role,duties:e.duties,skills:e.skills,evidence_type:e.evidence_type === 'specific_company' && e.source && e.verified_at ? 'specific_company' : 'industry_reference',label:e.evidence_type === 'specific_company' && e.source && e.verified_at ? '可追溯的特定企业材料，适用范围须逐项核验' : '行业参考，非当前企业正式申请条件',source:e.source || null}))
}
export function decideSales(raw, jobs = [], today) {
  const ctx = parseContext(raw), f = ctx.facts
  const has = key => !!f[key] && String(f[key].value).trim() !== ''
  const yes = key => f[key]?.value === true
  const parent = ctx.customer_role === '家长'
  const required = ['targetRole','experience','major','grade','city','mode','duration','availableFrom','applicationIntent','serviceNatureKnown',...(parent ? ['studentParticipation','goalsAligned']:[])]
  const missing = required.filter(k=>!has(k))
  const validTime = has('availableFrom') && /^\d{4}-\d{2}-\d{2}$/.test(String(f.availableFrom.value)) && (()=>{try{startWindow('',String(f.availableFrom.value));return true}catch{return false}})()
  if (has('duration') && !(Number(f.duration.value)>0)) missing.push('duration')
  if (has('availableFrom') && !validTime) missing.push('availableFrom')
  if (has('mode') && !['线上PTA','远程人事实习','实地人事实习'].includes(String(f.mode.value))) missing.push('mode')
  const readiness = missing.length===0 && yes('applicationIntent') && yes('serviceNatureKnown') && (!parent || (yes('studentParticipation') && yes('goalsAligned')))
  const q = Object.fromEntries(Object.entries(f).map(([k,v])=>[k,v.value]))
  const duration = Number(q.duration)
  const candidates = readiness ? searchJobs(jobs,{view:ctx.view,company:q.targetCompany,role:q.targetRole,major:q.major,grade:q.grade,city:q.city,mode:q.mode,duration_months:duration,availableFrom:q.availableFrom},today) : []
  const matches = candidates.filter(j=>j.eligible)
  const confirmedPrices = ctx.selected_job_id ? jobs.filter(j=>j.id===ctx.selected_job_id && j.status==='available' && j.quote_authorized === true).map(j=>({job_id:j.id,title:j.title,customer_price:salePrice(j)})).filter(j=>j.customer_price!==null) : []
  const quote = readiness && matches.some(j=>j.price_confirmed)
  let stage='S1', action='承接来源与机会认知', question=questions.targetRole, reason='尚无目标或需求证据，先承接咨询'
  if (has('targetRole') || has('need')) {stage='S2';action='挖掘需求与已有经历';question=has('experience')?questions.need:questions.experience;reason='已知目标或需求，仍需真实经历和痛点证据'}
  if (has('experience') && (has('targetRole') || has('need'))) {stage='S3';action='基于岗位要求建立价值共识';question=questions.valueAcknowledged;reason='已有经历证据；以可追溯JD或明确标注的行业参考解释差距，不预设能力'}
  if (yes('valueAcknowledged') || yes('problemUnderstood') || has('correctiveEvidence') || (ctx.source_channel==='小红书' && has('targetRole') && has('experience') && yes('applicationIntent'))) {stage='S4';action='收集影响匹配的信息';question=questions[missing[0]] || questions.applicationIntent;reason='价值方向已认可或具体岗位申请意愿明确，补充实际匹配条件'}
  if (readiness) {stage='S5';action='查询岗位并核实适配条件';question=candidates.length ? '你希望优先核实哪个候选岗位的申请条件？' : '你希望调整哪个岗位或地点条件继续查找？';reason='目标、口述经历、专业年级、地点形式、周期、到岗时间及意愿证据完整，可直接匹配'}
  if (quote && has('valueAcknowledged') && yes('valueAcknowledged')) {stage='S6';action='说明已确认项目售价与限制';reason='匹配条件充分且存在已核验要求和售价的候选项目'}
  const objection = String(q.objection || '')
  const objectionType = /预算|太贵|价格|费用|钱/.test(objection)?'budget':/真假|骗|信任|授权|证明/.test(objection)?'trust':/父母|家长|商量|决策/.test(objection)?'decision':/时间|到岗|上课|周期/.test(objection)?'time':/专业|资格|经验|条件/.test(objection)?'fit':objection?'clarification':null
  const objectionQuestions={budget:'你希望先明确哪一项费用或预算限制？',trust:'你最希望核实服务主体、申请流程还是具体交付？',decision:'这件事还需要和哪位实际参与者确认？',time:questions.availableFrom,fit:questions.experience,clarification:'关于这个顾虑，你最希望先确认哪一点？'}
  if (has('objection')) {stage='S7';action=`回应具体异议：${objectionType}`;question=objectionQuestions[objectionType];reason='存在客户原话支持的具体异议；按预算、信任、决策、时间或适配分别路由'}
  if (['成交','回流','不继续'].includes(q.outcome)) {stage='S8';action=q.outcome==='成交'?'人工复核成交及交付安排':'尊重意愿并回流';question='后续安排是否需要工作人员进一步核实？';reason='工作人员录入了有证据的结果，Agent不执行收款或签约'}
  const risks=[]
  const productPitchReady=readiness || (has('need') && has('experience') && (!parent || (yes('studentParticipation') && yes('goalsAligned'))))
  if (parent && (!yes('studentParticipation') || !yes('goalsAligned')) && !(stage==='S8' && q.outcome!=='成交')) {stage=has('studentParticipation')?'S3':'S2';action='确认学生意愿和共同目标，暂停长期陪跑推荐';question=!yes('studentParticipation')?questions.studentParticipation:questions.goalsAligned;reason='家长支付意愿不能替代学生参与意愿';risks.push('学生参与或目标一致性未满足，不推进长期陪跑')}
  if (!jobs.length) risks.push('正式岗位资料未导入；当前不能确认项目匹配或项目售价')
  if (!has('experience')) risks.push('允许口述经历初筛，无需强制索取简历')
  return {source_channel:ctx.source_channel,customer_role:ctx.customer_role,current_stage:stage,verified_facts:f,missing_information:missing.map(k=>labels[k]),customer_core_need:q.need || q.targetRole || '待了解实际需求',pain_point_evidence:[f.need?.evidence,f.experience?.evidence].filter(Boolean),value_alignment_status:has('correctiveEvidence')?'客户提供反证，按证据修正判断，无需强迫认同':yes('problemUnderstood')?'客户已理解当前问题，无需强迫认同':yes('valueAcknowledged')?'客户已明确认可':f.valueAcknowledged?.value===false?'客户暂不认可，尊重判断':'尚未确认，不强迫认同',match_ready:readiness,quote_allowed:quote,product_pitch_ready:productPitchReady,objection_type:objectionType,next_best_action:action,next_best_question:question,risk_flags:risks,transition_reason:reason,jd_references:[],catalog_loaded:jobs.length>0,opportunity_available:jobs.some(j=>j.quota_status==='available_for_matching_business_confirmed'),matches:candidates,confirmed_price_information:confirmedPrices,review_required:true}
}
export function writeSales(brain, message = '', action = 'reanalyze') {
  return renderReply(writerInput(brain,message),action)
}
export function assertCareerDelivery(reply) {
  if (typeof reply !== 'string' || /\d[\d,.]*\s*元|报价|促签|购买|推荐.{0,8}(陪跑|公司产品|付费)/.test(reply)) throw new Error('职业规划逐字稿含销售或报价内容，请重新生成并人工复核')
}
export function salesResult(mode, form, jobs = [], action = 'reanalyze', previous, jdEntries = []) {
  const brain = decideSales(form.salesContext,jobs)
  brain.jd_references = lookupJD(jdEntries, String(brain.verified_facts.targetRole?.value || ''))
  if (action !== 'reanalyze' && previous?.sales_brain && JSON.stringify(previous.sales_brain) !== JSON.stringify(brain)) throw new Error('事实或岗位条件已变化，请先重新分析')
  const writerIntent = {price:/价格|多少钱|收费|费用/.test(form.studentMessage || ''),apply:/怎么申请|如何申请|投递/.test(form.studentMessage || '')}
  if(action !== 'reanalyze' && previous?.writer_intent && JSON.stringify(previous.writer_intent)!==JSON.stringify(writerIntent)) throw new Error('问题已变化，请先重新分析')
  return {task_mode:mode,writer_intent:writerIntent,sales_brain:brain,internal_analysis:{student_type:brain.customer_role,current_stage:brain.current_stage,core_need:brain.customer_core_need,missing_information:brain.missing_information,risk_flags:brain.risk_flags,reply_goal:brain.next_best_action,manual_review_required:true,manual_review_reason:'草稿须人工审阅；不自动发送',product_fit:brain.match_ready?'可进入岗位核实':'证据不足，先诊断',quote_status:brain.quote_allowed?'仅可说明已确认项目售价':'项目售价尚不可确认',key_limits:['不保证到岗或申请结果','传媒未核验原价不报价']},recommended_reply:writeSales(brain,form.studentMessage || '',action),facts_used:Object.entries(brain.verified_facts).map(([k,v])=>`${labels[k]}：${v.value}`),uncertain_items:brain.risk_flags,execution_mode:'rules',demo_mode:false}
}

export const explanationInstruction = '这是内部解释任务。销售阶段、匹配资格、报价权限、事实及限制由服务端规则确定，不得修改。只解释当前节点和下一步理由，不推荐产品、不添加业务事实。recommended_reply字段在本任务仅用作内部解释，不作为对客回复。'
export async function explainSales(result, explain) {
  const commentary = await explain(result.sales_brain)
  if (typeof commentary !== 'string' || !commentary.trim()) throw new Error('模型解释为空')
  return {...result,model_commentary:commentary.slice(0,4000),execution_mode:'rules_with_model_explanation'}
}
