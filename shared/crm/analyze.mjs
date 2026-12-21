import {salesResult,explainSales} from '../sales.mjs'
import {CrmError} from './store.mjs'
export async function analyzeCustomer(store,p,customer,conversation,{jobs=[],jd=[],channel='校园地推',modelExplanation=null}={}) {
 const context=await store.buildContext(p,customer,conversation)
 const facts=Object.fromEntries(Object.entries(context.profile.facts).map(([k,v])=>[k,{value:v.value,evidence:`已确认消息 ${v.source_message_id}`}]))
 let result=salesResult('student_reply',{studentMessage:context.latest_message,salesContext:{source_channel:channel,customer_role:context.profile.customer_role==='parent'?'家长':'学生本人',facts}},jobs,'reanalyze',undefined,jd)
 if(modelExplanation){if(!context.profile.consent.model_allowed)throw new CrmError('model_processing_consent_required',403);result=await explainSales(result,async()=>modelExplanation({context:context.model_context,decision:{stage:result.sales_brain.current_stage,goal:result.sales_brain.next_best_action,missing_information:result.sales_brain.missing_information}}))}
 const recommendation_id=await store.recordRecommendation(p,customer,conversation,result,context.model_context)
 return {customer_id:customer,conversation_id:conversation,recommendation_id,result,context_sources:{confirmed_fact_count:Object.keys(facts).length,recent_real_message_count:context.model_context.recent_messages.length},sent:false}
}
