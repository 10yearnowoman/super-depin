function encode(bytes) {
  const view = new Uint8Array(bytes)
  let text = ''
  for (let i = 0; i < view.length; i += 8192) text += String.fromCharCode(...view.subarray(i, i + 8192))
  return btoa(text)
}
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
export const uuid=()=>crypto.randomUUID()
export class Cipher {
 constructor(keys,active) {this.keys=keys;this.active=active;if(!keys[active]||decode(keys[active]).length!==32)throw new Error('客户数据加密配置无效')}
 async key(id){if(!this.keys[id])throw new Error('缺少历史数据解密密钥');return crypto.subtle.importKey('raw',decode(this.keys[id]),'AES-GCM',false,['encrypt','decrypt'])}
 async seal(value,aad){const iv=crypto.getRandomValues(new Uint8Array(12));const result=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(aad)},await this.key(this.active),new TextEncoder().encode(JSON.stringify(value)));return JSON.stringify({v:1,kid:this.active,iv:encode(iv),data:encode(result)})}
 async open(cipher,aad){const row=JSON.parse(cipher);const result=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(row.iv),additionalData:new TextEncoder().encode(aad)},await this.key(row.kid),decode(row.data));return JSON.parse(new TextDecoder().decode(result))}
}
