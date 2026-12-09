export type CustomerFact={value:string|boolean;source_message_id:string;confirmed_status:string;updated_at:string}
export type CustomerProfile={customer_id:string;student_id?:string|null;customer_role:string;conversation_id:string;facts:Record<string,CustomerFact>;consent:{granted:boolean;model_allowed:boolean};current_sop:{stage:string}|null;message_state:string;messages:Array<{message_id:string;content:string;sender_role:string;sent_at:string;source:string;revoked:boolean}>}
export type SidebarState={status:'idle'|'loading'|'ready'|'error';profile:CustomerProfile|null;error:string|null}
export class SidebarController {
 version=0;state:SidebarState={status:'idle',profile:null,error:null};private abort:AbortController|null=null
 constructor(private resolve:(identity:string,signal:AbortSignal)=>Promise<CustomerProfile>,private publish:(s:SidebarState)=>void){}
 invalidate(error:string|null=null){this.version++;this.abort?.abort();this.abort=null;this.state={status:error?'error':'idle',profile:null,error};this.publish(this.state)}
 async load(identity:string){this.invalidate();const version=this.version;if(!identity){this.invalidate('无法识别当前客户，未读取任何缓存');return}this.abort=new AbortController();this.state={status:'loading',profile:null,error:null};this.publish(this.state);try{const profile=await this.resolve(identity,this.abort.signal);if(version!==this.version)return;this.state={status:'ready',profile,error:null};this.publish(this.state)}catch(error){if(version!==this.version)return;this.state={status:'error',profile:null,error:error instanceof Error?error.message:'客户读取失败'};this.publish(this.state)}}
}
