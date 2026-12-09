export type Fact = { value: string | boolean; evidence: string }
export type SalesContext = {source_channel:'校园地推'|'小红书'|'视频号家长';customer_role:'学生本人'|'家长';facts:Record<string,Fact>;view?:'all'|'media';selected_job_id?:string}
export type Job = {id:string;pool:'all'|'media';company:string;title:string;industry:string;project:string;source:string;category:string;mode:string;majors:string[];grades:string[];locations:string[];duration_months:number|null;status:string;requirements_verified:boolean;confirmed_start_date?:string|null;internal_source_price?:number|null;customer_price?:number|null;price_status?:string;jd_evidence_type?:string;requirement_source?:string|null;requirement_verified_at?:string|null;quote_authorized?:boolean;quota_status?:string;suggested_customer_price?:number|null;duration_text?:string}
export type Match = {job_id:string;title:string;company:string;source:string;project:string;fit_reasons:string[];disqualifiers:string[];pending_confirmation:string[];next_verification_question:string;eligible:boolean;start_policy:string;start_window:string;in_window:boolean|null;approximate:boolean;confirmed_start_date:string|null;customer_price:number|null;price_confirmed:boolean;last_verified_at:string|null;jd_evidence_type:string}
export type Brain = {source_channel:SalesContext['source_channel'];customer_role:SalesContext['customer_role'];current_stage:string;verified_facts:Record<string,Fact>;missing_information:string[];customer_core_need:string;pain_point_evidence:string[];value_alignment_status:string;match_ready:boolean;quote_allowed:boolean;product_pitch_ready:boolean;objection_type:string|null;next_best_action:string;next_best_question:string;risk_flags:string[];transition_reason:string;catalog_loaded:boolean;opportunity_available:boolean;jd_references:unknown[];matches:Match[];confirmed_price_information:Array<{job_id:string;title:string;customer_price:number|null}>;review_required:boolean}
export const CHANNELS:string[]
export const FACTS:string[]
export const questions:Record<string,string>
export function parseContext(input?:unknown):SalesContext
export function salePrice(job:Job):number|null
export function startWindow(project:string,date:string):{start_policy:string;start_window:string;in_window:boolean|null;approximate:boolean}
export function searchJobs(jobs:Job[],query?:Record<string,unknown>,today?:string):Match[]
export function lookupJD(entries:Array<{role:string;duties:string[];skills:string[];evidence_type:string;source?:string;verified_at?:string;evidence_to_request?:string}>,role:string):unknown[]
export function decideSales(ctx?:unknown,jobs?:Job[],today?:string):Brain
export function writeSales(brain:Brain,message?:string,action?:string):string
export function salesResult(mode:string,form:Record<string,unknown>,jobs?:Job[],action?:string,previous?:{sales_brain?:Brain;writer_intent?:{price:boolean;apply:boolean}},jdEntries?:Parameters<typeof lookupJD>[0]):{task_mode:string;sales_brain:Brain;internal_analysis:{student_type:string;current_stage:string;core_need:string;missing_information:string[];risk_flags:string[];reply_goal:string;manual_review_required:boolean;manual_review_reason:string;product_fit:string;quote_status:string;key_limits:string[]};recommended_reply:string;facts_used:string[];uncertain_items:string[];execution_mode:string;demo_mode:boolean;writer_intent:{price:boolean;apply:boolean}}

export function assertCareerDelivery(reply:unknown):void

export const explanationInstruction:string
export function explainSales<T extends ReturnType<typeof salesResult>>(result:T,explain:(brain:Brain)=>Promise<string>):Promise<T & {model_commentary:string}>
