export function uuid():string
export class Cipher {constructor(keys:Record<string,string>,active:string);seal(value:unknown,aad:string):Promise<string>;open(value:string,aad:string):Promise<any>}
