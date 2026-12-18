import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {masterRows,retention} from './history.mjs';

const old = {record_id:'recA',公司:'甲',岗位:'研发',工作地点:'北京 上海',招聘类型:'春招',开始时间:'2026/10/02',公告链接:'https://example.com/jobs/123',投递链接:'https://example.com/apply?id=234'};

test('keeps application IDs distinct and accepts only equivalent tracking URLs for the same announcement',()=>{
  const source={...old,record_id:'recS',工作地点:['北京','上海'],投递链接:old.投递链接+'&utm_source=news'};
  const result=masterRows([old],[source]);
  assert.deepEqual(result.records[0].aliases,['recS']);
  assert.equal(result.summary.updates_within_history,1);
  const other=masterRows([old],[{...source,投递链接:'https://example.com/apply?id=235'}]);
  assert.deepEqual(other.records[0].aliases,[]);
  assert.equal(other.summary.pending.hold_changed_business_fields,1);
});

test('local master entry point writes only the target, verifies source and archive values, and resumes idempotently',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'master-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const name of ['sync.mjs','history.mjs']) fs.copyFileSync(new URL(name,import.meta.url),path.join(dir,name));
  const state=path.join(dir,'state.json'), cli=path.join(dir,'mock');
  const archive=[old,{...old,record_id:'recA2'}, {...old,record_id:'recOnly',公司:'乙',岗位:'采购'}];
  archive.push({...old,record_id:'recEarly',公司:'早期',开始时间:'2026-02-24'});
  const live=[{...old,record_id:'recS',工作地点:['北京','上海']},{...old,record_id:'recFresh',公司:'丙',岗位:'设计',公告链接:'https://example.com/jobs/500',投递链接:'',开始时间:'2026-10-15',工作地点:['北京'],父记录:[{id:'recS'}]}];
  fs.writeFileSync(state,JSON.stringify({arch:archive,src:live,dst:[{record_id:'recBlank'},{record_id:'recOld',公司:'已过期',开始时间:'2026-02-24'}]}));
  fs.writeFileSync(cli,`#!/usr/bin/env node
const fs=require('node:fs'),file=${JSON.stringify(state)},state=JSON.parse(fs.readFileSync(file)),a=process.argv.slice(2),op=a[1],arg=k=>a[a.indexOf(k)+1],id=arg('--table-id');
const rev=id=>state[id].length+(id==='dst' && fs.existsSync(file+'.rev')?fs.readFileSync(file+'.rev').length:0);
const writable='dst';
if(fs.existsSync(file+'.cloud')){
 const write=['+record-batch-create','+record-batch-update','+record-delete'].includes(op);
 if(arg('--as')!==(write?'bot':'user'))process.exit(91);
 if(write && (id!==writable||op==='+record-delete'||arg('--base-token')!=='dstbase'||process.env.TEST_TABLES||!process.env.LARKSUITE_CLI_CONFIG_DIR.endsWith('/feishu-master-writer/config')))process.exit(92);
}
const names=['公司','岗位','工作地点','招聘类型','开始时间','公告链接','投递链接','父记录'];
const fields=names.map(name=>({name,id:name,type:({工作地点:'select',父记录:'link',开始时间:'datetime'})[name]||'text'}));
const reply=data=>console.log(JSON.stringify({ok:true,data}));
if(op==='+table-list' && fs.existsSync(file+'.read502')){
 fs.unlinkSync(file+'.read502');console.error(JSON.stringify({error:{code:502}}));process.exit(4);
}
if(op==='+table-list')reply({tables:Object.keys(state).map(id=>({id,name:id==='dst'?'招聘岗位总表':id==='src'?'秋招&春招汇总':'招聘历史快照｜2026-09',rev:rev(id),records_count:state[id].length}))});
else if(op==='+field-list'){
 const grid=fs.existsSync(file+'.grid');
 if(grid && id==='src')for(const name of ['标记','标记 (1)','薪资','招聘亮点'])fields.push({name,type:'text'});
 if(grid && id==='dst')fields.push({name:'公司名称',type:'text',primary:true},{name:'标记',type:'text'});
 if(id==='dst')fields.push({name:'同步主键',type:'text',primary:!grid},{name:'源记录ID',type:'text'},{name:'同步状态',type:'text'});
 reply({fields,total:fields.length});
}else if(op==='+field-search-options'){const options=['北京','上海','旧城','New Town','春招'].filter(v=>!(id==='dst' && v==='上海' && fs.existsSync(file+'.gap'))).map(name=>({name}));reply({options,total:options.length});}
else if(op==='+record-list'){const rows=state[id];fs.writeFileSync('records.ndjson',rows.map(r=>JSON.stringify(r)).join('\\n'));console.log(JSON.stringify({rev:rev(id),table_id:id,records_count:rows.length,has_more:false}));}
else if((op==='+record-batch-create'||op==='+record-batch-update')&&id==='dst'){
 const payload=JSON.parse(fs.readFileSync(arg('--json').slice(1)));
 if(payload.create_records)for(const row of payload.create_records)state.dst.push({...row,record_id:(fs.existsSync(file+'.grid')?'recGrid':'recT')+state.dst.length});
 else for(const [key,changes] of Object.entries(payload.update_records))Object.assign(state.dst.find(r=>r.record_id===key),changes);
 fs.appendFileSync(file+'.rev','1');
 fs.writeFileSync(file,JSON.stringify(state));
 if(fs.existsSync(file+'.lost')){fs.unlinkSync(file+'.lost');console.error(JSON.stringify({error:{code:502}}));process.exit(4);}
 reply({});
}else process.exit(90);
`,{mode:0o700});
  const run=(flag,extra={})=>spawnSync(process.execPath,['sync.mjs',flag],{cwd:dir,encoding:'utf8',env:{PATH:process.env.PATH,
    SOURCE_BASE_TOKEN:'srcbase',TARGET_BASE_TOKEN:'dstbase',SOURCE_TABLE_ID:'src',TARGET_TABLE_ID:'dst',FEISHU_HISTORY_TABLE_ID:'arch',
    FEISHU_HISTORY_EXPECTED_ROWS:'4',FEISHU_HISTORY_EXPECTED_CUTOFF:'2026-10-02',FEISHU_SYNC_WRITE_ENABLED:'true',LARK_CLI:cli,TEST_TABLES:state,...extra}});
  const plan=run('--master-plan');assert.equal(plan.status,0,plan.stderr);assert.equal(JSON.parse(fs.readFileSync(state)).dst.length,2);
  const originalState = fs.readFileSync(state, 'utf8');
  assert.match(plan.stdout,/"planned_delete":0/);
  assert.match(plan.stdout,/"projected_rows":5/);
  const full = run('--master-apply',{TARGET_MAX_ROWS:'4'});
  assert.notEqual(full.status,0);
  assert.match(full.stderr,/容量不足/);
  assert.equal(fs.readFileSync(state,'utf8'),originalState);
  fs.writeFileSync(state+'.gap','1');
  const dryGap = run('--master-plan');
  assert.equal(dryGap.status,0,dryGap.stderr);
  assert.match(dryGap.stdout,/"blocked":true/);
  assert.match(dryGap.stdout,/"missing_options":1/);
  assert.doesNotMatch(dryGap.stdout,/上海/);
  const missingOption = run('--master-apply');
  assert.notEqual(missingOption.status,0);
  assert.match(missingOption.stderr,/选择项缺失/);
  assert.equal(fs.readFileSync(state,'utf8'),originalState);
  fs.unlinkSync(state+'.gap');
  const legacy = JSON.parse(originalState);
  legacy.arch[2].工作地点 = '旧城 New Town';
  legacy.arch[3].工作地点 = '旧城';
  legacy.src[1].工作地点 = ['New Town', '北京'];
  fs.writeFileSync(state, JSON.stringify(legacy));
  const restored = run('--master-apply');
  assert.equal(restored.status, 0, restored.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)).dst.find(r => r.公司 === '乙').工作地点, ['旧城','New Town']);
  legacy.src[1].工作地点 = ['New', 'Town', 'New Town'];
  fs.writeFileSync(state, JSON.stringify(legacy));
  const ambiguous = run('--master-apply');
  assert.notEqual(ambiguous.status, 0);
  assert.match(ambiguous.stderr, /工作地点.*多种解释/);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)), legacy);
  fs.writeFileSync(state, originalState);
  const ref='refs/heads/cursor/feishu-history-check-dfad';
  const cloud={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',FEISHU_MASTER_REQUEST:'daily-sync',
    GITHUB_REPOSITORY:'10yearnowoman/super-depin',GITHUB_REF:ref,
    GITHUB_WORKFLOW_REF:'10yearnowoman/super-depin/.github/workflows/feishu-sync.yml@'+ref,RUNNER_TEMP:dir};
  for(const overrides of [{GITHUB_EVENT_NAME:'schedule'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_REF:'refs/heads/other'},
    {FEISHU_MASTER_REQUEST:'plan'},{GITHUB_WORKFLOW_REF:'other-workflow'},{FEISHU_SYNC_WRITE_ENABLED:'false'}]){
    const blocked=run('--master-apply',{...cloud,...overrides});
    assert.notEqual(blocked.status,0);assert.match(blocked.stderr,/写入未授权/);
  }
  fs.writeFileSync(state+'.cloud','1');
  const applied=run('--master-apply',cloud);assert.equal(applied.status,0,applied.stderr);
  const after=JSON.parse(fs.readFileSync(state));assert.deepEqual(after.src,live);assert.deepEqual(after.arch,archive);
  assert.equal(after.dst.length,5);assert.deepEqual(after.dst.slice(0,2),JSON.parse(originalState).dst);assert.match(applied.stdout,/"remaining_rows":19995/);assert.match(applied.stdout,/"verified_business_rows":3/);
  assert.deepEqual(after.dst.find(r=>r.公司==='乙').工作地点,['北京','上海']);
  assert.deepEqual(after.dst.find(r=>r.公司==='丙').父记录,[{id:after.dst.find(r=>r.公司==='甲').record_id}]);
  fs.unlinkSync(state+'.cloud');
  const retry=run('--master-apply');assert.equal(retry.status,0,retry.stderr);assert.match(retry.stdout,/"created":0/);
  const targetOnly = after.dst.find(r => r.公司 === '乙');
  targetOnly.公告链接 = '[' + old.公告链接 + '](' + old.公告链接 + ')';
  fs.writeFileSync(state,JSON.stringify(after));
  const renderedLink = run('--master-apply');
  assert.equal(renderedLink.status, 0, renderedLink.stderr);
  after.dst.find(r=>r.公司==='甲').岗位='他人修改';fs.writeFileSync(state,JSON.stringify(after));
  const conflict=run('--master-apply');assert.notEqual(conflict.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(state)),after);
  assert.match(conflict.stdout, /"conflicting_rows":1/);
  assert.doesNotMatch(conflict.stdout, /他人修改/);
  fs.writeFileSync(state+'.cloud','1');
  const scheduled=cloud;
  fs.writeFileSync(state+'.read502','1');
  const preview=run('--master-plan',{...cloud,FEISHU_MASTER_REQUEST:'daily-plan'});
  assert.equal(preview.status,0,preview.stderr);
  assert.match(preview.stdout,/"read_retry":1/);
  assert.match(preview.stdout,/"planned_update":1/);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)),after);
  const daily=run('--master-apply',scheduled);assert.equal(daily.status,0,daily.stderr);
  assert.equal(JSON.parse(fs.readFileSync(state)).dst.find(r=>r.公司==='甲').岗位,'研发');
  const noDate=JSON.parse(fs.readFileSync(state));
  noDate.src.find(r=>r.record_id==='recFresh').开始时间=null;fs.writeFileSync(state,JSON.stringify(noDate));
  const withheld=run('--master-apply',scheduled);
  assert.equal(withheld.status,0,withheld.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)),noDate);
  const dropped=JSON.parse(JSON.stringify(noDate));
  dropped.src=dropped.src.filter(row=>row.record_id!=='recFresh');
  fs.writeFileSync(state,JSON.stringify(dropped));
  const unsafe=run('--master-apply',scheduled);
  assert.notEqual(unsafe.status,0);
  assert.match(unsafe.stderr,/保护阈值/);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)),dropped);
  // A 1-in-20 disappearance is within the guard. Verify status-only, repeat and restoration.
  const previous=JSON.parse(JSON.stringify(noDate));
  previous.src=live;
  for(let i=0;i<18;i++){
    previous.src.push({...live[1],公司:'补充'+i,record_id:'recExtra'+i,公告链接:'https://example.org/jobs/'+(2000+i)});
  }
  fs.writeFileSync(state,JSON.stringify(previous));
  const seeded=run('--master-apply',scheduled);
  assert.equal(seeded.status,0,seeded.stderr);
  const populated=JSON.parse(fs.readFileSync(state));
  const missing=JSON.parse(JSON.stringify(populated));
  missing.src=missing.src.filter(row=>row.record_id!=='recFresh');
  fs.writeFileSync(state,JSON.stringify(missing));
  const marked=run('--master-apply',scheduled);
  assert.equal(marked.status,0,marked.stderr);
  assert.match(marked.stdout,/"deleted":0,"deletion_marked":1/);
  const saved=JSON.parse(fs.readFileSync(state));
  const expectedRows=missing.dst.map(r=>r.源记录ID==='recFresh'?{...r,同步状态:'待确认删除'}:r);
  assert.deepEqual(saved.dst,expectedRows);
  const again=run('--master-apply',scheduled);
  assert.equal(again.status,0,again.stderr);assert.match(again.stdout,/"deletion_marked":0/);
  saved.src=populated.src;
  fs.writeFileSync(state,JSON.stringify(saved));
  const back=run('--master-apply',scheduled);
  assert.equal(back.status,0,back.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)),populated);
  // The removed archive cleanup command must never gain access to either table.
  assert.notEqual(run('--prune-history',{...cloud,FEISHU_MASTER_REQUEST:'prune-history'}).status,0);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)),populated);
  // Simulate an accepted create with a 502 receipt. The next plan must discover it.
  const interrupted=JSON.parse(JSON.stringify(populated));
  interrupted.src.push({...live[1],公司:'恢复测试',record_id:'recRecovery',公告链接:'https://example.org/jobs/9222'});
  fs.writeFileSync(state,JSON.stringify(interrupted));
  fs.writeFileSync(state+'.lost','1');
  const uncertain=run('--master-apply',cloud);
  assert.notEqual(uncertain.status,0);assert.match(uncertain.stdout,/"write_uncertain":true/);
  assert.equal(JSON.parse(fs.readFileSync(state)).dst.length,populated.dst.length+1);
  const resumed=run('--master-apply',cloud);
  assert.equal(resumed.status,0,resumed.stderr);assert.match(resumed.stdout,/"created":0/);
  const checked=JSON.parse(fs.readFileSync(state));
  assert.equal(checked.dst.filter(r=>r.源记录ID==='recRecovery').length,1);
  assert.deepEqual(checked.arch,populated.arch);
  assert.deepEqual(checked.src,interrupted.src);
  // The visible company is never a record identity. Repeated labels must not merge jobs.
  fs.writeFileSync(state+'.grid','1');
  const grid=structuredClone(checked);
  grid.dst=grid.dst.filter(r=>r.同步主键);
  for(const r of grid.dst) r.公司名称=r.公司;
  for(const r of grid.src) Object.assign(r,{标记:'unused','标记 (1)':'unused',薪资:'unused',招聘亮点:'unused'});
  grid.dst[0].标记='manual';
  fs.writeFileSync(state,JSON.stringify(grid));
  const gridPlan=run('--master-plan',{...cloud,FEISHU_MASTER_REQUEST:'daily-plan'});
  assert.equal(gridPlan.status,0,gridPlan.stderr);
  assert.match(gridPlan.stdout,/"planned_create":0,"planned_delete":0,"planned_update":0/);
  const broken=structuredClone(grid);
  delete broken.dst[0].同步主键;
  fs.writeFileSync(state,JSON.stringify(broken));
  const reject=run('--master-apply',cloud);
  assert.notEqual(reject.status,0);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)),broken);
  grid.src.find(r=>r.record_id==='recFresh').公司='同名公司';
  grid.src.push({...live[1],公司:'同名公司',岗位:'公关',record_id:'recAnother',公告链接:'https://example.org/jobs/9955'});
  fs.writeFileSync(state,JSON.stringify(grid));
  const change=run('--master-apply',cloud);
  assert.equal(change.status,0,change.stderr);
  const updated=JSON.parse(fs.readFileSync(state));
  const sameName=updated.dst.filter(r=>r.公司名称==='同名公司');
  assert.equal(sameName.length,2);
  assert.equal(new Set(sameName.map(r=>r.同步主键)).size,2);
  assert.ok(sameName.every(r=>r.公司===r.公司名称));
  assert.equal(updated.dst[0].标记,'manual');
  assert.ok(updated.dst.every(r=>!r.薪资&&!r.招聘亮点));
  const stable=run('--master-plan',cloud);
  assert.equal(stable.status,0,stable.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)),updated);


});

test('a unique job-specific application can anchor an updated announcement but a shared portal cannot',()=>{
  for(const [application, matches] of [['https://example.org/jobs/876',true],['https://example.org/careers',false]]){
    const archive={...old,投递链接:application};
    const src={...archive,record_id:'recS',公告链接:'https://news.example.org/articles/432'};
    const result=masterRows([archive],[src]);
    assert.equal(result.records[0].aliases.length,matches?1:0);
    assert.equal(result.summary.updates_within_history,matches?1:0);
  }
});


test('retention includes midnight in Beijing and distinguishes missing dates from malformed values',()=>{
  assert.equal(retention('2026-02-24T15:59:59Z'),'older');
  assert.equal(retention('2026-02-24T16:00:00Z'),'keep');
  assert.equal(retention('2026/02/25'),'keep');
  assert.equal(retention(null),'undated');
  assert.equal(retention('2026-02-31'),'unrecognized');
});

test('daily dispatcher serializes OAuth, pins main and has no destructive operation',()=>{
  const yml=fs.readFileSync(new URL('../.github/workflows/feishu-sync.yml',import.meta.url),'utf8');
  const action=fs.readFileSync(new URL('../.github/actions/feishu-auth-probe/action.yml',import.meta.url),'utf8');
  assert.equal(yml.match(/- cron:/g)?.length,1);
  assert.match(yml,/cron: "17 19 \* \* \*"/);
  assert.match(yml,/group: feishu-hiring-sync/);
  assert.match(yml,/ref: refs\/heads\/main/);
  assert.match(yml,/environment: feishu-master-write/);
  assert.match(yml,/git rev-parse HEAD/);
  assert.match(yml,/FEISHU_MASTER_PAUSED/);
  assert.doesNotMatch(yml+action,/prune-history|record-delete/);
  assert.match(action,/--master-apply[\s\S]*FEISHU_SYNC_WRITE_ENABLED=false node .*--master-plan/);
});
