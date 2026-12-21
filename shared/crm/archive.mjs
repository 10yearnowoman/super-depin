import {uuid} from './crypto.mjs'
export class MockArchiveProvider {
 constructor(rows,{failAfter=null}={}){this.rows=rows;this.failAfter=failAfter;this.calls=0;this.namespace='mock_archive';this.capabilities={raw_messages:true,summary:false}}
 async pull({afterSeq,limit=100}){if(this.failAfter!==null&&this.calls++>=this.failAfter)throw new Error('mock_sync_interrupted');const rows=this.rows.filter(r=>r.archive_seq>afterSeq).sort((a,b)=>a.archive_seq-b.archive_seq).slice(0,limit);return {mode:'raw',rows,nextSeq:rows.length?Math.max(...rows.map(r=>r.archive_seq)):afterSeq,hasMore:rows.length===limit}}
}
export class OneWeiProvider {
 constructor(client){this.client=client;this.namespace='onewei_summary';this.capabilities={raw_messages:false,summary:true}}
 async pull(){return {mode:'summary_only',rows:[],reason:'逐条原文接口未确认，不能将摘要视为原始消息'}}
 async summary(identity){if(!this.client?.getSummary)throw new Error('onewei_summary_api_not_configured');return this.client.getSummary(identity)}
}
export class OfficialArchiveProvider {
 constructor(nativeBridge){this.bridge=nativeBridge;this.namespace='official_archive';this.capabilities={raw_messages:true,summary:false}}
 async pull({afterSeq,limit=100}){if(!this.bridge?.getChatData||!this.bridge.decryptRandomKey||!this.bridge.decryptData||!this.bridge.parseMessage)throw new Error('official_native_sdk_service_required');const page=await this.bridge.getChatData(afterSeq,limit);const rows=[];for(const item of page.items){const key=await this.bridge.decryptRandomKey(item.publickey_ver,item.encrypt_random_key);const plain=await this.bridge.decryptData(key,item.encrypt_chat_msg);rows.push(...await this.bridge.parseMessage(plain,item.seq))}return {mode:'raw',rows,nextSeq:page.nextSeq,hasMore:page.hasMore}}
}
export async function syncArchive(store,corp,provider,{limit=100,maxPages=10}={}){
 const cursor=await store.stmt('SELECT seq FROM crm_sync_cursors WHERE corp_id=? AND provider_namespace=?',corp,provider.namespace).first();let seq=cursor?.seq||0,pages=0
 try{while(pages++<maxPages){const page=await provider.pull({afterSeq:seq,limit});if(page.mode==='summary_only')return {mode:'summary_only',reason:page.reason,seq};if(page.nextSeq<seq||page.hasMore&&page.nextSeq===seq)throw new Error('non_advancing_cursor');await store.ingest(corp,provider.namespace,page.rows,page.nextSeq);seq=page.nextSeq;if(!page.hasMore)break}return {mode:'raw',seq,pages}}
 catch{await store.stmt('INSERT INTO crm_sync_errors VALUES(?,?,?,?,?,?)',uuid(),corp,provider.namespace,seq,'sync_interrupted',store.clock()).run();throw new Error('archive_sync_interrupted_retry_from_saved_cursor')}
}
