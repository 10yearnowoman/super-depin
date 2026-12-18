import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Exercise the real entry point with no user config, network or production credentials.
const fake = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const op = args[1];
const source = args[args.indexOf('--base-token') + 1] === 'src';
const scenario = process.env.SCENARIO;
fs.appendFileSync(process.env.TRACE, op + '\\n');
const rows = source ? [{record_id:'rec1', title:'private-fixture'}] : [];
if (scenario === 'empty') rows.length = 0;
if (!source && ['empty','removed','missing','same'].includes(scenario)) {
  rows.push({record_id:'recT', key:'rec1', 源记录ID:'rec1', 同步状态:'正常', title:'private-fixture'});
}
if (source && scenario === 'removed') rows[0].record_id = 'rec2';
if (source && scenario === 'missing') delete rows[0].title;
if (source && scenario === 'date') rows[0].date = '2026-12-01 10:20:56';
const tableArg = args.findIndex(arg => arg === '--table-id');
const archive = scenario === 'history' && tableArg >= 0 && args[tableArg+1] === 'tbl3';
const id = source ? 'tbl1' : archive ? 'tbl3' : 'tbl2';
const fields = [{name:'title',type:'text'}, {name:'date',type:'datetime'}];
if (scenario === 'history') {
  for (const name of ['公司','岗位','开始时间','公告链接','投递链接']) fields.push({name,type:'text'});
  const old = {record_id:'old', 公司:'甲', 岗位:'测试', 开始时间:'2026/09/30'};
  if (source || archive) rows.splice(0,rows.length,old);
  if (source) rows.push({...old,record_id:'new',公司:'乙',开始时间:'2026/10/01'});
}
if (source && scenario === 'no-source-fields') fields.length = 0;
if (source && scenario === 'reserved') fields.push({name:'同步状态',type:'text'});
if (source && scenario === 'redaction') fields.push({name:'private-fixture',type:'text'});
if (!source) {
  fields.push(...['key','源记录ID','同步状态'].map(name => ({name,type:'text'})));
  fields[scenario === 'collision' ? 0 : fields.findIndex(f=>f.name==='key')].primary = true;
  if (scenario === 'no-marker') { delete fields[2].primary; fields[2].name = '同步主键'; }
  if (scenario === 'all-false') fields[2].primary = false;
  if (scenario === 'is-primary') { delete fields[2].primary; fields[2].is_primary = true; }
  if (scenario === 'two-markers') fields[0].is_primary = true;
  if (scenario === 'non-boolean') fields[2].primary = 'false';
  if (scenario === 'conflict') fields[2].is_primary = false;
  if (scenario === 'helper-key') { delete fields[2].primary; fields[3].primary = true; }
  if (scenario === 'duplicate-name') fields.push({...fields[0]});
  if (scenario === 'wrong-type') fields[2].type = 'select';
  if (scenario.startsWith('v1-')) {
    delete fields[2].primary;
    fields[2].name = '同步主键';
    fields.forEach((field, i) => { field.id = 'fld' + i; });
    if (scenario === 'v1-duplicate-id') fields[1].id = fields[0].id;
    if (scenario === 'v1-false') fields[2].primary = false;
  }
}
const total = fields.length + (!source && scenario === 'truncated' ? 1 : 0);
if (args[0] === 'api') {
  if (op !== 'GET' || args[2] !== '/open-apis/bitable/v1/apps/dst/tables/tbl2/fields' ||
      args[args.indexOf('--as')+1] !== 'user') process.exit(99);
  const {page_token} = JSON.parse(args[args.indexOf('--params')+1]);
  let items = fields.map((f,i) => ({field_id:f.id, field_name:f.name, type:1, is_primary:i===2}));
  if (scenario === 'v1-id') items[1].field_id = 'fldOther';
  if (scenario === 'v1-name') items[0].field_name = 'private-fixture';
  if (scenario === 'v1-type') items[2].type = 2;
  if (scenario === 'v1-multiple') items[0].is_primary = true;
  if (scenario === 'v1-missing') items[2].is_primary = false;
  if (scenario === 'v1-repeat') items[1] = items[0];
  if (scenario === 'v1-incomplete') items.pop();
  if (scenario === 'v1-bad-flag') items[2].is_primary = 'true';
  if (scenario === 'v1-denied') { console.error('private-fixture'); process.exit(1); }
  items.reverse();
  const more = (scenario === 'v1-pages' || scenario === 'v1-cursor') && !page_token;
  if (more) items = items.slice(0,2);
  if (page_token === 'next') items = items.slice(2);
  console.log(JSON.stringify({ok:true,data:{items,total,has_more:more,page_token:scenario === 'v1-cursor'?'':'next'}}));
} else if (op === '+record-list') {
  fs.writeFileSync('records.ndjson', rows.map(r => JSON.stringify(r)).join('\\n'));
  console.log(JSON.stringify({table_id:id,rev:1,has_more:false,records_count:rows.length}));
} else if (op === '+table-list' || op === '+field-list') {
  const tables = [{id,rev:1,records_count:rows.length}];
  if (scenario === 'history' && !source && !archive) tables.push({id:'tbl3',rev:1,records_count:1});
  console.log(JSON.stringify({ok:true,data:{fields,total,tables}}));
} else process.exit(99);
`;

function run(t, scenario, flags = [], extra = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'feishu-test-'));
  t.after(() => fs.rmSync(cwd, { recursive:true, force:true }));
  const cli = path.join(cwd, 'mock');
  const trace = path.join(cwd, 'trace');
  fs.writeFileSync(cli, fake, { mode:0o700 });
  fs.writeFileSync(trace, '');
  fs.copyFileSync(new URL('./sync.mjs', import.meta.url), path.join(cwd, 'sync.mjs'));
  fs.copyFileSync(new URL('./history.mjs', import.meta.url), path.join(cwd, 'history.mjs'));
  const result = spawnSync(process.execPath, ['sync.mjs', ...flags], {
    cwd, encoding:'utf8', timeout:30000,
    env:{ PATH:process.env.PATH, SCENARIO:scenario, TRACE:trace, LARK_CLI:cli,
      SOURCE_BASE_TOKEN:'src', TARGET_BASE_TOKEN:'dst', SOURCE_TABLE_ID:'tbl1', TARGET_TABLE_ID:'tbl2', ...extra },
  });
  assert.equal(result.error, undefined);
  assert.doesNotMatch(result.stdout + result.stderr, /private-fixture/);
  assert.doesNotMatch(fs.readFileSync(trace, 'utf8'), /batch|create|update|delete/);
  if (scenario === 'v1-false') assert.doesNotMatch(fs.readFileSync(trace, 'utf8'), /GET/);
  if (result.stderr.includes('schema_') || scenario === 'v1-denied') {
    assert.doesNotMatch(fs.readFileSync(trace, 'utf8'), /record-list|field-search-options/);
    assert.doesNotMatch(fs.readFileSync(path.join(cwd, 'logs/sync.jsonl'), 'utf8'), /private-fixture/);
  }
  return result;
}

for (const scenario of ['v1-one','v1-pages']) {
  test('verify unmarked target by matching all field IDs and names: ' + scenario, t => {
    const r = run(t, scenario, ['--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /"matched_fields":5,"primary_verified":true/);
    assert.match(r.stdout, /dry_run=success writes=0/);
  });
}
test('v1 permission failure stays redacted and stops before record access', t => {
  const r = run(t, 'v1-denied', ['--dry-run']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /目标表主字段核验/);
});
test('explicit is_primary also supports a read-only plan', t => {
  const r = run(t, 'is-primary', ['--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"primary_count":1/);
  assert.match(r.stdout, /writes=0/);
});
for (const [scenario, code] of Object.entries({
  'no-source-fields':'source_empty', truncated:'target_incomplete', reserved:'reserved_collision',
  'duplicate-name':'target_duplicate', 'no-marker':'primary_missing', 'all-false':'primary_missing',
  'two-markers':'primary_multiple', 'non-boolean':'primary_invalid', conflict:'primary_invalid',
  'helper-key':'primary_reserved', 'wrong-type':'primary_type', collision:'primary_collision',
  redaction:'mismatch',
  'v1-false':'primary_missing', 'v1-id':'index_mismatch', 'v1-name':'index_mismatch',
  'v1-type':'primary_type', 'v1-multiple':'primary_multiple', 'v1-missing':'primary_missing',
  'v1-repeat':'index_mismatch', 'v1-incomplete':'index_incomplete', 'v1-bad-flag':'index_mismatch',
  'v1-cursor':'index_pagination', 'v1-duplicate-id':'field_id_invalid',
})) {
  test('stop before row access: ' + scenario, t => {
    const r = run(t, scenario, ['--dry-run']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp('schema_' + code + ' '));
    if (scenario === 'no-marker') {
      assert.match(r.stdout, /"sync_key_text":true/);
      assert.match(r.stdout, /"primary_present":false/);
    }
    if (scenario === 'all-false') assert.match(r.stdout, /"primary_present":true/);
  });
}

test('default mode only plans a creation', t => {
  const r = run(t, 'new');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"planned_create":1/);
  assert.match(r.stdout, /writes=0/);
});
test('historical baseline scopes the real dry-run to one new source row', t => {
  const r = run(t,'history',['--dry-run'],{
    FEISHU_HISTORY_TABLE_ID:'tbl3',FEISHU_HISTORY_EXPECTED_ROWS:'1',FEISHU_HISTORY_EXPECTED_CUTOFF:'2026-09-30',
  });
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/"in_archive":1,"new":1/);
  assert.match(r.stdout,/"planned_create":1/);
  assert.match(r.stdout,/dry_run=success writes=0/);
});
test('identical snapshot plans no changes', t => {
  const r = run(t, 'same', ['--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"planned_create":0,"planned_update":0/);
});
for (const [scenario, expected] of Object.entries({
  empty:/源表为空/, removed:/删除过多/, missing:/字段缺失/, date:/日期精度/, collision:/主字段/,
})) {
  test('block unsafe apply before mutation: ' + scenario, t => {
    const r = run(t, scenario, ['--apply'], {FEISHU_SYNC_WRITE_ENABLED:'true'});
    assert.equal(r.status, 1);
    assert.match(r.stderr, expected);
    if (scenario === 'removed') assert.match(r.stdout, /"planned_deletion_markers":1/);
    if (scenario === 'missing') assert.match(r.stdout, /"ambiguous_clears":1/);
    if (scenario === 'date') assert.match(r.stdout, /"lossy_dates":1/);
  });
}
test('reject identical table IDs', t => assert.match(run(t,'new',[],{TARGET_TABLE_ID:'tbl1'}).stderr,/ID 相同/));
test('reject unapproved apply', t => assert.match(run(t,'new',['--apply']).stderr,/写入未授权/));
test('reject apply even with switch in Actions', t => assert.match(run(t,'new',['--apply'],
  {GITHUB_ACTIONS:'true',FEISHU_SYNC_WRITE_ENABLED:'true'}).stderr,/写入未授权/));

test('login only requests Base reads and refuses Actions before invoking the CLI', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'feishu-auth-test-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.copyFileSync(new URL('./auth-state.mjs', import.meta.url), path.join(cwd, 'auth-state.mjs'));
  const cli = path.join(cwd, 'mock-cli');
  const trace = path.join(cwd, 'arguments.json');
  // Fail immediately after recording arguments. No OAuth response or browser invocation.
  fs.writeFileSync(cli, `#!/usr/bin/env node
require('node:fs').writeFileSync('arguments.json', JSON.stringify(process.argv.slice(2)));
process.exit(1);
`, { mode: 0o700 });
  const attempt = actions => spawnSync(process.execPath, ['auth-state.mjs', 'login', cli], {
    cwd, encoding: 'utf8', timeout: 10000, env: { PATH: process.env.PATH, GITHUB_ACTIONS: actions },
  });
  assert.match(attempt('true').stderr, /disabled on GitHub Actions/);
  assert.equal(fs.existsSync(trace), false);
  assert.match(attempt('false').stderr, /Could not initiate/);
  assert.deepEqual(JSON.parse(fs.readFileSync(trace, 'utf8')), [
    'auth', 'login', '--scope', 'base:table:read base:field:read base:record:read', '--no-wait', '--json',
  ]);
});

function authFixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'feishu-auth-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.copyFileSync(new URL('./auth-state.mjs', import.meta.url), path.join(cwd, 'auth-state.mjs'));
  const invoke = (args, env = {}) => spawnSync(process.execPath, ['auth-state.mjs', ...args], {
    cwd, encoding: 'utf8', timeout: 10000,
    env: { PATH: cwd + ':' + process.env.PATH, LARK_AUTH_STATE_KEY: 'a'.repeat(64), ...env },
  });
  return { cwd, invoke };
}

test('login requires CLI confirmation of renewal and all read permissions without printing payloads', t => {
  const { cwd, invoke } = authFixture(t);
  const cli = path.join(cwd, 'mock-cli');
  fs.writeFileSync(path.join(cwd, 'xdg-open'), '#!/bin/sh\ntest -z "$LARK_AUTH_STATE_KEY"\n', {mode: 0o700});
  fs.writeFileSync(cli, `#!/usr/bin/env node
if (process.env.LARK_AUTH_STATE_KEY) process.exit(2);
if (process.argv.includes('--no-wait')) {
  console.log(JSON.stringify({device_code:'private-fixture', verification_url:'https://accounts.feishu.cn/private-fixture'}));
} else console.log(process.env.RESULT);
`, {mode: 0o700});
  const good = { event: 'authorization_complete', user_name: 'private-fixture', missing: [],
    granted: ['base:table:read', 'base:field:read', 'base:record:read'], refresh_token_issued: true };
  for (const [change, status] of [[{},0], [{refresh_token_issued:false},1], [{refresh_token_issued:undefined},1],
    [{granted:['base:record:read']},1], [{missing:['base:field:read']},1], [{event:'pending'},1]]) {
    const result = invoke(['login', cli], { RESULT: JSON.stringify({...good, ...change}) });
    assert.equal(result.status, status, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /private-fixture/);
  }
});

test('three clean directories inherit the preceding encrypted state, reject wrong key and tampering', t => {
  const {cwd, invoke} = authFixture(t);
  const file = i => path.join(cwd, String(i), 'fixture');
  fs.mkdirSync(path.join(cwd, '0'));
  for (let i = 0; i < 3; i++) {
    fs.writeFileSync(file(i), String(i));
    assert.equal(invoke(['seal', String(i), 'state.enc']).status, 0);
    assert.equal(invoke(['open', 'state.enc', String(i+1)]).status, 0);
    assert.equal(fs.readFileSync(file(i+1), 'utf8'), String(i));
  }
  assert.equal(invoke(['open', 'state.enc', '3']).status, 1);
  assert.equal(invoke(['open', 'state.enc', '4'], {LARK_AUTH_STATE_KEY:'b'.repeat(64)}).status, 1);
  fs.appendFileSync(path.join(cwd, 'state.enc'), 'tampered');
  assert.equal(invoke(['open', 'state.enc', '5']).status, 1);
  assert.equal(fs.existsSync(file(5)), false);
});

test('Linux session bundles both roots without config logs and rejects unsafe or incomplete credentials', t => {
  const {cwd, invoke} = authFixture(t);
  const config = path.join(cwd, 'session/config');
  const store = path.join(cwd, 'session/data/lark-cli');
  fs.mkdirSync(config, {recursive:true});
  fs.mkdirSync(store, {recursive:true});
  const seal = () => invoke(['seal-session','session','pack.enc']);
  fs.writeFileSync(path.join(config, 'config.json'), JSON.stringify({apps:[{
    appId:'cli_fixture', brand:'feishu', users:[{userOpenId:'ou_test'}],
    appSecret:{source:'keychain', id:'appsecret:cli_fixture'},
  }]}));
  fs.writeFileSync(path.join(config,'auth.log'), 'exclude');
  fs.writeFileSync(path.join(store,'master.key'), Buffer.alloc(32));
  fs.writeFileSync(path.join(store,'appsecret_cli_fixture.enc'), 'mock');
  assert.equal(seal().status, 1);
  fs.writeFileSync(path.join(store,'cli_fixture_ou_test.enc'), 'mock');
  assert.equal(seal().status, 0);
  assert.equal(invoke(['open-session','pack.enc','unpacked']).status, 0);
  assert.equal(fs.existsSync(path.join(cwd,'unpacked/config/auth.log')),false);
  fs.symlinkSync(path.join(config,'auth.log'),path.join(store,'external'));
  assert.equal(seal().status,1);
  fs.unlinkSync(path.join(store,'external'));
  fs.unlinkSync(path.join(config,'config.json'));
  assert.equal(seal().status,1);
});

test('both interactive helpers reject CI before download or upload', () => {
  for (const file of ['bootstrap.sh','upload-bootstrap.sh']) {
    const script = new URL('./' + file, import.meta.url).pathname;
    assert.equal(spawnSync('bash',['-n',script]).status,0);
    const result = spawnSync('bash',[script,'--prepare'],{env:{PATH:process.env.PATH,GITHUB_ACTIONS:'true'}});
    assert.equal(result.status,1);
  }
});

test('rotation refuses existing pairs, partial uploads and unknown permissions before login', t => {
  const {cwd} = authFixture(t);
  const script = new URL('./bootstrap.sh', import.meta.url).pathname;
  const mock = path.join(cwd, 'gh');
  fs.writeFileSync(mock, `#!/bin/bash
if [[ $1 != api ]]; then touch unexpected; exit 1; fi
if [[ "$NAMES" == unavailable ]]; then exit 1; fi
printf '%s\\n' SOURCE_BASE_TOKEN SOURCE_TABLE_ID LARK_AUTH_STATE_KEY "$NAMES"
`, {mode:0o700});
  fs.writeFileSync(path.join(cwd,'curl'), '#!/bin/bash\ntouch unexpected; exit 1\n', {mode:0o700});
  for (const NAMES of ['LARK_AUTH_STATE_KEY_V2', 'LARK_AUTH_STATE_BLOB_V2',
    'LARK_AUTH_STATE_BLOB','LARK_AUTH_STATE_KEY_V2\nLARK_AUTH_STATE_BLOB_V2','unavailable']) {
    const r = spawnSync('bash', [script, '--rotate'], {cwd, encoding:'utf8',
      env:{PATH:cwd+':'+process.env.PATH, NAMES}});
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Cannot list|partial pair/);
    assert.equal(fs.existsSync(path.join(cwd, 'unexpected')), false);
  }
});

test('probe and plan both bind the V2 key and never fall back to the legacy key', () => {
  for (const workflow of ['feishu-auth-probe','feishu-sync']) {
    const yml = fs.readFileSync(new URL('../.github/workflows/'+workflow+'.yml',import.meta.url),'utf8');
    assert.match(yml,/secrets\.LARK_AUTH_STATE_KEY_V2\b/);
    assert.doesNotMatch(yml,/secrets\.LARK_AUTH_STATE_(KEY|BLOB)\b/);
    if (workflow === 'feishu-auth-probe') assert.match(yml,/secrets\.LARK_AUTH_STATE_BLOB_V2\b/);
  }
});
