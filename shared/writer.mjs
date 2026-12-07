// Brain -> minimal Writer input -> Guard. Internal analysis never enters Writer.
export function writerInput(brain, customerMessage='') {
 const priceAsk=/价格|多少钱|收费|费用/.test(customerMessage), applyAsk=/怎么申请|如何申请|投递/.test(customerMessage), timingAsk=/到岗|入职|什么时候|日期/.test(customerMessage), openingAsk=/还能投|能投吗|开放|名额|真实性|是真的吗/.test(customerMessage)
 const prices=(brain.quote_allowed ? brain.matches.filter(m=>m.eligible&&m.price_confirmed) : brain.confirmed_price_information || []).slice(0,1).map(m=>({title:m.title,amount:m.customer_price})).filter(m=>Number.isFinite(m.amount))
 return {customer_message:customerMessage.slice(0,2000),goal:brain.risk_flags.some(r=>r.includes('学生参与'))?'confirm_student_willingness':priceAsk?'answer_price':applyAsk?'answer_application':timingAsk?'answer_timing':openingAsk?'answer_opening':'continue_conversation',facts:{prices:priceAsk?prices:[],has_candidates:brain.matches.length>0},question:brain.next_best_question,necessary_limits:{paid_service:priceAsk||applyAsk||openingAsk,application_review:priceAsk||applyAsk||openingAsk||timingAsk},tone:'neutral'}
}
const internalTerms=/业务方已确认|两个岗位池|销售状态机|通关条件|人工核验标记|quote_allowed|match_ready|SOP|Sales Brain|Writer|Guard|内部风控/
export function guardReply(text,input) {
 if(typeof text!=='string'||!text.trim()||internalTerms.test(text))throw new Error('回复含内部信息，已阻止发送草稿')
 if(/(?:保证|包|一定|肯定).{0,5}(入职|录取|通过|offer)|免审核|官方授权|无限次免费匹配/i.test(text))throw new Error('回复含未经允许的承诺')
 const allowed=input.facts.prices.map(p=>Number(p.amount))
 for(const match of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*元/g))if(!allowed.includes(Number(match[1].replaceAll(',',''))))throw new Error('回复出现未经确认的金额')
 if((text.match(/[？?]/g)||[]).length>1)throw new Error('本轮只应提出一个主要问题')
 if(text.split(/[。！？]/).filter(v=>v.trim()).length>3)throw new Error('回复超过三句话')
 return text
}
export function renderReply(input,action='reanalyze') {
 let sentences=[]
 if(input.goal==='answer_price')sentences.push(input.facts.prices.length?`${input.facts.prices[0].title}的服务费用是${input.facts.prices[0].amount}元，申请条件和具体安排还需要确认。`:'这是付费项目服务，具体费用我先按你咨询的岗位确认后再告诉你。')
 else if(input.goal==='answer_application')sentences.push('这是付费项目服务，你可以先口述相关经历，申请条件和流程我会按具体岗位说明。')
 else if(input.goal==='answer_timing')sentences.push('具体到岗时间要结合项目审核和排期，我先按你的时间了解能否衔接。')
 else if(input.goal==='answer_opening')sentences.push('可以先了解你问的这个岗位；这是付费项目服务，当前申请条件和安排我还需要确认。')
 else if(input.goal==='confirm_student_willingness')sentences.push('我们先听听孩子自己的想法，再决定是否继续。')
 else sentences.push(action==='warmer'?'可以，我们先从你最关心的事情说起。':action==='professional'?'我们先结合你的实际情况判断下一步。':action==='regenerate'?'我们按你的目标继续梳理。':'我先结合你目前的情况往下看。')
 if(input.goal==='answer_price' && /怎么申请|如何申请|投递/.test(input.customer_message))sentences.push('也可以先口述经历，了解是否适合申请。')
 let question=input.question || '你最希望先解决什么问题？'
 if(input.goal==='answer_opening'&&/目标|方向|哪一类岗位/.test(question))question='可以说说你做过哪些相关课程或项目吗？'
 if(input.goal==='answer_application')question='你做过哪些和这个岗位相关的课程、作品或项目？'
 if(action==='shorter'&&input.goal==='continue_conversation')sentences=[]
 sentences.push(question)
 return guardReply(sentences.join(''),input)
}
