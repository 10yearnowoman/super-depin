import type {Cipher} from './crypto.mjs'
export interface D1Statement {bind(...values:unknown[]):D1Statement;first<T=any>():Promise<T|null>;all<T=any>():Promise<{results:T[]}>;run():Promise<unknown>}
export interface CrmDatabase {prepare(sql:string):D1Statement;batch(statements:D1Statement[]):Promise<unknown[]>}
export class CrmError extends Error {code:string;status:number;constructor(code:string,status?:number)}
export class CustomerStore {constructor(db:CrmDatabase,cipher:Cipher,options?:{retentionDays?:number;clock?:()=>string})}
