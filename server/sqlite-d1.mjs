import { createRequire } from 'node:module'
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
// D1-compatible prepared statements and atomic batch, backed by local SQLite.
export function sqliteD1(file, schema) {
 const db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON;');if(schema)db.exec(schema)
 function statement(sql,args=[]){const execute=(mode)=>{const q=db.prepare(sql);if(mode==='first')return q.get(...args)||null;if(mode==='all')return {results:q.all(...args)};const info=q.run(...args);return {success:true,meta:{changes:Number(info.changes)}}};return {bind:(...values)=>statement(sql,values),first:async()=>execute('first'),all:async()=>execute('all'),run:async()=>execute('run'),_execute:()=>execute('run')}}
 return {prepare:statement,batch:async statements=>{db.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s._execute());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}},close:()=>db.close(),raw:db}
}
