#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import {retention} from './history.mjs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const gridMigration = args.length===1 && args[0]==='--company-migration';
const master = gridMigration || args.length === 1 && ['--master-plan','--master-apply'].includes(args[0]);
const apply = args.length === 1 && ['--apply','--master-apply'].includes(args[0]);
const cloudWriter = process.env.GITHUB_ACTIONS === 'true' && master && apply &&
  process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
  process.env.FEISHU_MASTER_REQUEST === 'daily-sync' &&
  process.env.GITHUB_REPOSITORY === '10yearnowoman/super-depin' &&
  process.env.GITHUB_REF === 'refs/heads/cursor/feishu-history-check-dfad' &&
  process.env.GITHUB_WORKFLOW_REF === `${process.env.GITHUB_REPOSITORY}/.github/workflows/feishu-sync.yml@${process.env.GITHUB_REF}`;
const writeAllowed = apply && process.env.FEISHU_SYNC_WRITE_ENABLED === 'true' &&
  (process.env.GITHUB_ACTIONS !== 'true' || cloudWriter);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LOG_PATH = path.join(ROOT, 'logs', 'sync.jsonl');
const LOCK_PATH = path.join(ROOT, '.sync.lock');
const LOCAL_TZ = 'Asia/Shanghai';

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function acquireLock() {
  fs.mkdirSync(ROOT, { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(LOCK_PATH, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      return () => {
        try { fs.closeSync(fd); } catch {}
        try { fs.unlinkSync(LOCK_PATH); } catch {}
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let owner;
      try { owner = JSON.parse(fs.readFileSync(LOCK_PATH, 'utf8')); } catch {}
      let alive = false;
      if (Number.isInteger(owner?.pid) && owner.pid > 0) {
        try { process.kill(owner.pid, 0); alive = true; } catch (killErr) { alive = killErr.code === 'EPERM'; }
      }
      if (alive) throw new Error('已有同步任务持有锁，当前运行已退出。');
      try { fs.unlinkSync(LOCK_PATH); } catch (unlinkErr) { if (unlinkErr.code !== 'ENOENT') throw unlinkErr; }
    }
  }
  throw new Error('无法取得同步锁。');
}

function safeError(err) {
  if (err?.safeMessage) return err.safeMessage;
  if (err?.code) return `本地操作失败 (${err.code})`;
  return String(err?.message || '未知错误').slice(0, 240);
}

function cli(args, options = {}) {
  if (!writeAllowed && !['+table-list', '+field-list', '+record-list', '+record-get', '+field-search-options'].includes(args[0])) {
    throw new Error('只读模式禁止写入');
  }
  const isMutation = ['+record-batch-create','+record-batch-update'].includes(args[0]);
  if (!isMutation && !['+table-list','+field-list','+record-list','+record-get','+field-search-options'].includes(args[0])) {
    throw new Error('同步禁止删除和其他未授权操作');
  }
  if (cloudWriter && isMutation) {
    if (args[1] !== '--base-token' || args[2] !== requiredEnv('TARGET_BASE_TOKEN') ||
        args[3] !== '--table-id' || args[4] !== requiredEnv('TARGET_TABLE_ID')) {
      throw new Error('写入目标与招聘岗位总表不符');
    }
    return runCli(['base', ...args], {...options, writer:true});
  }
  // Only replay reads. A lost create receipt does not imply the server rejected it.
  for (let attempt=0;;attempt++) {
    try { return runCli(['base', ...args], options); }
    catch (err) {
      if (!master || isMutation || attempt>=3 || ![429,500,502,503,504].includes(err.apiCode)) throw err;
      console.log(JSON.stringify({read_retry:attempt+1,api_code:err.apiCode}));
      pause(1000 * 2**attempt);
    }
  }
}

// CLI calls already run synchronously under the single-process sync lock.
function pause(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms); }

function runCli(args, options) {
  const cliPath = process.env.LARK_CLI || 'lark-cli';
  const isWindowsShim = process.platform === 'win32' && !/\.(exe|com)$/i.test(cliPath);
  const writer = options.writer ? path.join(requiredEnv('RUNNER_TEMP'),'feishu-master-writer') : null;
  const cliEnv = writer ? {PATH:process.env.PATH, LANG:'C.UTF-8', HOME:path.join(writer,'home'),
    LARKSUITE_CLI_CONFIG_DIR:path.join(writer,'config'), LARKSUITE_CLI_DATA_DIR:path.join(writer,'data')} : process.env;
  const result = spawnSync(cliPath, [...args, '--as', writer ? 'bot' : 'user'], {
    cwd: options.cwd || ROOT,
    encoding: 'utf8',
    windowsHide: true,
    shell: isWindowsShim,
    timeout: options.timeout || 180000,
    maxBuffer: 16 * 1024 * 1024,
    env: cliEnv,
  });
  if (result.error) {
    const error = new Error(`lark-cli 无法完成 ${options.operation || 'API'} 操作`);
    error.safeMessage = error.message;
    throw error;
  }
  if (result.status !== 0) {
    let diagnostic = '';
    let apiCode;
    for (const output of [result.stderr, result.stdout]) {
      try {
        const problem = JSON.parse(output)?.error;
        if (Number.isSafeInteger(problem?.code) && problem.code > 0) {
          apiCode = problem.code;
          diagnostic = ', API code ' + problem.code;
          break;
        }
      } catch { /* Raw CLI output may contain private data. */ }
    }
    const error = new Error(`lark-cli ${options.operation || 'API'} 返回失败 (exit ${result.status}${diagnostic})`);
    error.safeMessage = error.message;
    error.apiCode = apiCode;
    throw error;
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    const error = new Error(`lark-cli ${options.operation || 'API'} 返回了无法解析的响应`);
    error.safeMessage = error.message;
    throw error;
  }
}

function requireOk(response, operation) {
  if (!response || response.ok !== true) {
    const type = response?.error?.type || response?.code || 'api_error';
    const error = new Error(`${operation} 失败 (${type})`);
    error.safeMessage = error.message;
    throw error;
  }
  return response.data;
}

function reportedLimits(table) {
  const limits = {};
  for (const key of ['row_limit','record_limit','records_limit','max_rows','max_records',
                     'max_record_count','max_records_count','row_quota','record_quota','row_capacity']) {
    if (Number.isSafeInteger(table[key]) && table[key] > 0) limits[key] = table[key];
  }
  return limits;
}

// Some API versions provide no row entitlement. Never substitute TARGET_MAX_ROWS for a platform quota.
function targetLimitEvidence(baseToken, tableId, listed) {
  if (apply || Object.keys(listed).length || !/^[A-Za-z0-9_-]+$/.test(baseToken) || !/^tbl[A-Za-z0-9_-]+$/.test(tableId)) return listed;
  try {
    const endpoint = `/open-apis/base/v3/bases/${baseToken}/tables/${tableId}`;
    const reply = runCli(['api','GET',endpoint,'--format','json'],{operation:'目标表容量元数据'});
    const detail = reply?.data?.table ?? reply?.data;
    if (reply?.ok && detail?.id === tableId) return reportedLimits(detail);
  } catch { /* optional metadata only */ }
  return listed;
}

function tableInfo(baseToken, tableId) {
  const data = requireOk(cli(['+table-list', '--base-token', baseToken, '--format', 'json'], { operation: 'table-list' }), '读取数据表列表');
  const table = data.tables?.find(item => item.id === tableId);
  if (!table) throw new Error(`无法在授权文件中找到配置的数据表`);
  if (table.rev == null || table.records_count == null) throw new Error('表元数据缺失');
  const limits = reportedLimits(table);
  return { id: table.id, name: table.name, count: Number(table.records_count), rev: Number(table.rev), limits };
}

function fieldList(baseToken, tableId, side) {
  const data = requireOk(cli(['+field-list', '--base-token', baseToken, '--table-id', tableId, '--format', 'json'], { operation: 'field-list' }), '读取字段结构');
  // v1.0.99 returns a page plus total. Never infer a complete schema from a partial page.
  const fields = data?.fields;
  const total = Number.isSafeInteger(data?.total) && data.total >= 0 ? data.total : null;
  const count = Array.isArray(fields) ? fields.length : null;
  console.log(JSON.stringify({ schema_side: side, field_count: count, field_total: total }));
  if (count === null || total === null || count !== total) {
    throw new Error(`schema_${side}_incomplete 字段清单不完整或总数无效`);
  }
  if (!count) throw new Error(`schema_${side}_empty 字段清单为空`);
  if (fields.some(f => typeof f?.name !== 'string' || !f.name.trim() || typeof f.type !== 'string' || !f.type.trim())) {
    throw new Error(`schema_${side}_invalid 字段名称或类型无效`);
  }
  return fields;
}

// Base v3 may omit both primary flags. Resolve the index using the official
// bitable v1 read endpoint and require a bijection with the v3 snapshot.
function resolvePrimary(baseToken, tableId, fields) {
  if (fields.some(f => Object.hasOwn(f, 'primary') || Object.hasOwn(f, 'is_primary'))) return fields;
  const byId = new Map();
  for (const field of fields) {
    const id = field.id ?? field.field_id;
    if (typeof id !== 'string' || !id) return fields; // validateSchema will reject unmarked fields
    if (byId.has(id) || (field.field_id != null && field.field_id !== id)) {
      throw new Error('schema_field_id_invalid 目标字段标识冲突');
    }
    byId.set(id, field);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(baseToken) || !/^tbl[A-Za-z0-9_-]+$/.test(tableId)) {
    throw new Error('schema_target_invalid 目标表标识格式无效');
  }
  const endpoint = `/open-apis/bitable/v1/apps/${baseToken}/tables/${tableId}/fields`;
  const seen = new Set();
  const tokens = new Set();
  let primary;
  let pageToken;
  do {
    const params = JSON.stringify({ page_size: 100, page_token: pageToken });
    const result = runCli(['api', 'GET', endpoint, '--params', params, '--format', 'json'],
      { operation: '目标表主字段核验' });
    const page = result?.data;
    if (result?.ok !== true || !Array.isArray(page?.items) || !page.items.length ||
        typeof page.has_more !== 'boolean' || (page.total != null && page.total !== fields.length)) {
      throw new Error('schema_index_incomplete 主字段核验清单不完整');
    }
    for (const item of page.items) {
      const field = byId.get(item?.field_id);
      if (!field || seen.has(item.field_id) || field.name !== item.field_name ||
          (Object.hasOwn(item, 'is_primary') && typeof item.is_primary !== 'boolean')) {
        throw new Error('schema_index_mismatch 两份字段清单不一致');
      }
      seen.add(item.field_id);
      if (item.is_primary === true) {
        if (primary) throw new Error('schema_primary_multiple 多个字段被标为主字段');
        if (item.type !== 1 || field.type !== 'text') throw new Error('schema_primary_type 主字段需为文本');
        primary = field;
      }
    }
    if (!page.has_more) break;
    pageToken = page.page_token;
    if (typeof pageToken !== 'string' || !/^[A-Za-z0-9_+/=-]+$/.test(pageToken) ||
        tokens.has(pageToken) || seen.size >= fields.length) {
      throw new Error('schema_index_pagination 主字段核验分页异常');
    }
    tokens.add(pageToken);
  } while (true);
  if (seen.size !== fields.length) throw new Error('schema_index_incomplete 字段核验数量不一致');
  if (!primary) throw new Error('schema_primary_missing 未识别到明确的主字段标记');
  console.log(JSON.stringify({ schema_check: 'bitable_v1', matched_fields: seen.size, primary_verified: true }));
  return fields.map(f => f === primary ? { ...f, is_primary: true } : f);
}

function fieldOptionNames(baseToken, tableId, fieldId) {
  const names = [];
  let offset = 0;
  let total;
  while (total === undefined || offset < total) {
    const data = requireOk(cli([
      '+field-search-options', '--base-token', baseToken, '--table-id', tableId,
      '--field-id', fieldId, '--limit', '200', '--offset', String(offset), '--format', 'json',
    ], { operation: '读取字段选项' }), '读取字段选项');
    if (!Array.isArray(data.options) || !Number.isInteger(Number(data.total))) {
      throw new Error(`选择字段的选项分页响应不完整`);
    }
    const pageTotal = Number(data.total);
    if (total === undefined) total = pageTotal;
    else if (pageTotal !== total) throw new Error(`选择字段选项读取期间总数变化`);
    if (data.options.length === 0 && offset < total) throw new Error(`选择字段选项分页提前结束`);
    for (const option of data.options) {
      if (typeof option.name !== 'string') throw new Error(`选择字段包含无法识别的选项`);
      names.push(option.name);
    }
    offset += data.options.length;
  }
  if (names.length !== total) throw new Error(`选择字段选项完整性校验失败`);
  return new Set(names);
}

function readSelectOptionIndex(baseToken, tableId, fields) {
  const index = new Map();
  for (const field of fields) {
    if (field.type === 'select') index.set(field.name, fieldOptionNames(baseToken, tableId, field.id || field.field_id || field.name));
  }
  return index;
}

function parseRowsFile(filePath) {
  if (!fs.existsSync(filePath)) throw new Error('lark-cli 未生成记录页文件');
  const content = fs.readFileSync(filePath, 'utf8');
  if (!content.trim()) return [];
  return content.split(/\r?\n/).filter(Boolean).map((line, index) => {
    try { return JSON.parse(line); } catch { throw new Error(`记录页第 ${index + 1} 行无法解析`); }
  });
}

function readAllRows(baseToken, table, pageSize, label) {
  const rows = [];
  let offset = 0;
  let stableRev;
  let pageNumber = 0;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'depin-feishu-'));
  try {
    while (true) {
      pageNumber += 1;
      const outFile = 'records.ndjson';
      const manifest = cli([
        '+record-list', '--base-token', baseToken, '--table-id', table.id,
        '--limit', String(pageSize), '--offset', String(offset),
        '--format', 'ndjson', '--output', outFile, '--overwrite',
      ], { cwd: scratch, operation: `${label} 分页读取` });
      if (!manifest || manifest.table_id !== table.id || typeof manifest.has_more !== 'boolean') {
        throw new Error(`${label}第 ${pageNumber} 页缺少完整分页元数据`);
      }
      if (manifest.rev == null || !Number.isSafeInteger(Number(manifest.rev))) throw new Error(`${label}第 ${pageNumber} 页缺少修订号`);
      if (stableRev === undefined) stableRev = Number(manifest.rev);
      if (Number(manifest.rev) !== stableRev) throw new Error(`${label}读取期间修订号变化，已停止以避免漏行`);
      const pageRows = parseRowsFile(path.join(scratch, outFile));
      if (pageRows.length !== Number(manifest.records_count)) throw new Error(`${label}第 ${pageNumber} 页记录数校验失败`);
      rows.push(...pageRows);
      console.log(`${label}：已读取第 ${pageNumber} 页，累计 ${rows.length}/${table.count}`);
      if (!manifest.has_more) break;
      const next = Number(manifest.next_offset);
      if (!Number.isInteger(next) || next <= offset || next - offset !== pageRows.length) {
        throw new Error(`${label}分页游标异常，已停止以避免漏行`);
      }
      offset = next;
      if (pageNumber > Math.ceil(table.count / pageSize) + 1) throw new Error(`${label}分页超过预期页数`);
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  if (rows.length !== table.count) throw new Error(`${label}完整性校验失败：表清单 ${table.count} 行，分页读到 ${rows.length} 行`);
  return { rows, rev: stableRev };
}

function requireSourceSnapshot(baseToken, tableId, before, rows, rev, label) {
  const after = tableInfo(baseToken, tableId);
  if (after.count !== before.count || after.rev !== before.rev || rev !== before.rev) {
    throw new Error(`${label}在分页读取期间发生变化，已停止写入；下次运行会重新取完整快照`);
  }
  if (rows.length !== before.count) throw new Error(`${label}完整记录校验失败，已停止写入`);
}

// The user-facing index can show a company shared by many jobs.
// Only the separate stable key can identify a record in the master.
const gridIgnored = new Set(['标记', '标记 (1)', '招聘亮点', '薪资']);
function checkGridKeys(rows) {
  const keys = new Set();
  for (const row of rows) {
    const key = row.同步主键, id = row.源记录ID;
    const linked = typeof id === 'string' && id && ['正常','待确认删除'].includes(row.同步状态);
    const archived = !nonEmpty(id) && row.同步状态 === '历史归档';
    if (typeof key !== 'string' || keys.has(key) ||
        !(linked && key === 'source:' + id || (linked || archived) && /^archive:rec[A-Za-z0-9_-]+$/.test(key))) {
      throw new Error('总表同步主键或来源绑定不完整，禁止按公司名推断');
    }
    keys.add(key);
  }
}

function validateSchema(sourceFields, targetFields) {
  const targetByName = new Map(targetFields.map(field => [field.name, field]));
  const sourceByName = new Map(sourceFields.map(field => [field.name, field]));
  const marked = targetFields.filter(f => f.is_primary === true || f.primary === true);
  const malformed = targetFields.some(f =>
    ['is_primary', 'primary'].some(k => Object.hasOwn(f, k) && typeof f[k] !== 'boolean') ||
    (Object.hasOwn(f, 'is_primary') && Object.hasOwn(f, 'primary') && f.is_primary !== f.primary));
  const helpers = ['源记录ID', '同步状态'];
  const companyIndex = master && marked.length === 1 && marked[0].name === '公司名称';
  if (master && (targetByName.has('同步键') || sourceByName.has('同步主键') || sourceByName.has('公司名称'))) {
    throw new Error('总表迁移未完成或同步列名称冲突');
  }
  if (companyIndex) {
    helpers.push('同步主键');
    if (sourceByName.get('公司')?.type !== 'text') throw new Error('公司字段无效');
  }
  // Only emit counts and booleans. Never log field names, IDs, option values or raw CLI data.
  console.log(JSON.stringify({
    schema_check: 'primary', primary_count: marked.length,
    is_primary_present: targetFields.some(f => Object.hasOwn(f, 'is_primary')),
    primary_present: targetFields.some(f => Object.hasOwn(f, 'primary')),
    primary_flags_invalid: malformed,
    sync_key_text: targetByName.get('同步主键')?.type === 'text',
    helper_text_count: helpers.filter(name => targetByName.get(name)?.type === 'text').length,
    source_duplicate_names: sourceFields.length - sourceByName.size,
    target_duplicate_names: targetFields.length - targetByName.size,
  }));
  if (sourceByName.size !== sourceFields.length) throw new Error('schema_source_duplicate 源表字段名称重复');
  if (targetByName.size !== targetFields.length) throw new Error('schema_target_duplicate 目标表字段名称重复');
  if (helpers.some(name => sourceByName.has(name))) throw new Error('schema_reserved_collision 源字段与保留字段冲突');
  if (malformed) throw new Error('schema_primary_invalid 主字段标记类型无效或相互矛盾');
  if (!marked.length) throw new Error('schema_primary_missing 未识别到明确的主字段标记');
  if (marked.length > 1) throw new Error('schema_primary_multiple 多个字段被标为主字段');
  const primaryName = marked[0].name;
  if (helpers.includes(primaryName)) throw new Error('schema_primary_reserved 主字段与辅助字段冲突');
  if (sourceByName.has(primaryName)) throw new Error('schema_primary_collision 主字段与源字段重名');
  if (marked[0].type !== 'text') throw new Error('schema_primary_type 主字段需为文本');
  let missing = 0;
  let incompatible = 0;
  const supportedTypes = new Set(['text', 'select', 'datetime', 'link']);
  for (const source of sourceFields) {
    const target = targetByName.get(source.name);
    if (!target) missing++;
    if (!supportedTypes.has(source.type) || (target && target.type !== source.type)) incompatible++;
  }
  for (const helper of helpers) {
    const field = targetByName.get(helper);
    if (!field) missing++;
    else if (field.type !== 'text') incompatible++;
  }
  if (sourceFields.some(f => (f.type === 'link') !== (f.name === '父记录'))) {
    throw new Error('仅支持父记录自关联');
  }
  if (missing || incompatible) {
    throw new Error(`schema_mismatch 字段预检失败 missing=${missing} incompatible=${incompatible}`);
  }
  return { primaryName: companyIndex ? '同步主键' : primaryName, companyIndex, targetByName };
}

function canonicalDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    const ms = value > 100000000000 ? value : value * 1000;
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) return localDateString(date);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const naive = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/);
    if (naive) return naive[1] + " " + (naive[2] || "00:00").slice(0, 8).padEnd(8, ":00");
    const date = new Date(trimmed);
    if (!Number.isNaN(date.getTime())) return localDateString(date);
    return trimmed.replace('T', ' ').replace(/\+08:00$/, '').replace(/Z$/, '').slice(0, 19);
  }
  return JSON.stringify(value);
}

function localDateString(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: LOCAL_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = type => parts.find(part => part.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function writeDate(value) {
  const normalized = canonicalDate(value);
  return normalized ? normalized.slice(0, 16) : null;
}

function canonical(value, fieldType) {
  if (value === undefined || value === null || value === '') return null;
  if (fieldType === 'datetime') return canonicalDate(value);
  if (fieldType === 'select') {
    const labels = selectLabels(value).sort();
    return labels.length ? labels : null;
  }
  if (Array.isArray(value)) return value;
  return value;
}

function selectLabels(value) {
  if (value === undefined || value === null || value === '') return [];
  const values = Array.isArray(value) ? value : [value];
  return values.map(item => {
    if (typeof item === 'string' || typeof item === 'number') return String(item);
    if (item && typeof item === 'object') {
      for (const key of ['text', 'name', 'value', 'label']) {
        if (typeof item[key] === 'string') return item[key];
      }
    }
    throw new Error('源表选择字段的 API 值结构无法识别，已停止写入');
  });
}

function sameCell(left, right, fieldType) {
  return JSON.stringify(canonical(left, fieldType)) === JSON.stringify(canonical(right, fieldType));
}

function nonEmpty(value) {
  return value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0);
}

function collectRefs(value, validIds, found = new Set()) {
  if (typeof value === 'string') {
    if (validIds.has(value)) found.add(value);
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, validIds, found);
    return found;
  }
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) collectRefs(child, validIds, found);
  }
  return found;
}

function findUnresolvedRecordIds(value, validIds, unresolved = new Set()) {
  if (typeof value === 'string') {
    if (/^rec[A-Za-z0-9]+$/.test(value) && !validIds.has(value)) unresolved.add(value);
    return unresolved;
  }
  if (Array.isArray(value)) {
    for (const item of value) findUnresolvedRecordIds(item, validIds, unresolved);
    return unresolved;
  }
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) findUnresolvedRecordIds(child, validIds, unresolved);
  }
  return unresolved;
}

function buildSourceIndex(sourceRows) {
  const byId = new Map();
  for (const row of sourceRows) {
    if (typeof row.record_id !== 'string' || !row.record_id) throw new Error('源表存在缺少 record_id 的记录');
    if (byId.has(row.record_id)) throw new Error('源表 record_id 重复，已停止避免重复导入');
    byId.set(row.record_id, row);
  }
  const ids = new Set(byId.keys());
  const parents = new Map();
  let linkedCells = 0;
  for (const [id, row] of byId) {
    const value = row['父记录'];
    if (!nonEmpty(value)) { parents.set(id, []); continue; }
    linkedCells += 1;
    const refs = [...collectRefs(value, ids)];
    if (refs.length === 0) throw new Error('源表“父记录”存在非空值，但 API 返回的关联结构未能识别；已停止以防关系丢失');
    if (findUnresolvedRecordIds(value, ids).size) throw new Error('源表“父记录”指向当前快照之外的记录；已停止以防关系丢失');
    parents.set(id, refs);
  }
  return { byId, parents, linkedCells };
}

function buildTargetIndex(targetRows) {
  const bySourceId = new Map();
  const byRecordId = new Map();
  const targetRecordIds = new Set();
  for (const row of targetRows) {
    if (typeof row.record_id !== 'string' || !row.record_id) throw new Error('目标表存在缺少 record_id 的记录');
    if (targetRecordIds.has(row.record_id)) throw new Error('目标记录重复');
    targetRecordIds.add(row.record_id);
    byRecordId.set(row.record_id, row);
    const sourceId = row['源记录ID'];
    if (!nonEmpty(sourceId)) continue;
    if (bySourceId.has(String(sourceId))) throw new Error('目标表发现重复的源记录 ID，已停止以防覆盖错误记录');
    bySourceId.set(String(sourceId), row);
  }
  return { bySourceId, byRecordId, targetRecordIds };
}

function sourceFieldsForWrite(sourceRow, sourceFields, primaryName, sourceId) {
  const fields = {};
  for (const field of sourceFields) {
    if (field.type === 'link' && field.name === '父记录') continue;
    const value = sourceRow[field.name];
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    if (field.type === 'datetime') fields[field.name] = writeDate(value);
    else if (field.type === 'select') fields[field.name] = selectLabels(value);
    else fields[field.name] = value;
  }
  fields[primaryName] = sourceId;
  fields['源记录ID'] = sourceId;
  fields['同步状态'] = '正常';
  return fields;
}

function makeCreateList(sourceIndex, sourceFields, primaryName, targetIndex) {
  const out = [];
  for (const [sourceId, row] of sourceIndex.byId) {
    if (!targetIndex.bySourceId.has(sourceId)) out.push({ sourceId, fields: sourceFieldsForWrite(row, sourceFields, primaryName, sourceId) });
  }
  return out;
}

function makeUpdateList(sourceIndex, sourceFields, primaryName, targetIndex) {
  const updates = [];
  let changedCells = 0;
  for (const [sourceId, sourceRow] of sourceIndex.byId) {
    const targetRow = targetIndex.bySourceId.get(sourceId);
    if (!targetRow) continue;
    const fields = {};
    for (const field of sourceFields) {
      if (field.type === 'link' && field.name === '父记录') continue;
      const sourceValue = sourceRow[field.name];
      const targetValue = targetRow[field.name];
      if (!sameCell(sourceValue, targetValue, field.type)) {
        if (field.type === 'datetime') fields[field.name] = writeDate(sourceValue);
        else if (field.type === 'select') {
          const labels = selectLabels(sourceValue);
          fields[field.name] = labels.length ? labels : null;
        }
        else fields[field.name] = sourceValue ?? null;
        changedCells += 1;
      }
    }
    if (String(targetRow['源记录ID'] ?? '') !== sourceId) { fields['源记录ID'] = sourceId; changedCells += 1; }
    if (String(targetRow[primaryName] ?? '') !== sourceId) { fields[primaryName] = sourceId; changedCells += 1; }
    if (String(targetRow['同步状态'] ?? '') !== '正常') { fields['同步状态'] = '正常'; changedCells += 1; }
    if (Object.keys(fields).length) updates.push({ recordId: targetRow.record_id, fields });
  }
  return { updates, changedCells };
}

function makePlan(sourceIndex, sourceFields, primaryName, targetIndex, targetCount, maxRows) {
  const creates = makeCreateList(sourceIndex, sourceFields, primaryName, targetIndex);
  const ordinaryUpdates = makeUpdateList(sourceIndex, sourceFields, primaryName, targetIndex);
  const projectedCount = targetCount + creates.length;
  if (projectedCount > maxRows) throw new Error(`容量预检失败：目标表当前 ${targetCount} 行，预计新增 ${creates.length} 行，超过已确认容量 ${maxRows} 行`);
  return { creates, ordinaryUpdates };
}

function findMissingSelectValues(sourceIndex, sourceFields, targetOptionsByName) {
  const missingBySourceId = new Map();
  for (const field of sourceFields) {
    if (field.type !== 'select') continue;
    const allowed = targetOptionsByName.get(field.name) || new Set();
    for (const [sourceId, row] of sourceIndex.byId) {
      if (!nonEmpty(row[field.name])) continue;
      for (const label of selectLabels(row[field.name])) {
        if (allowed.has(label)) continue;
        if (!missingBySourceId.has(sourceId)) missingBySourceId.set(sourceId, []);
        if (!missingBySourceId.get(sourceId).some(item => item.fieldName === field.name && item.label === label)) {
          missingBySourceId.get(sourceId).push({ fieldName: field.name, label });
        }
      }
    }
  }
  return missingBySourceId;
}

function prioritizeOptionRows(items, getSourceId, missingBySourceId) {
  return items.sort((left, right) => {
    const leftScore = missingBySourceId.get(getSourceId(left))?.length || 0;
    const rightScore = missingBySourceId.get(getSourceId(right))?.length || 0;
    return rightScore - leftScore;
  });
}

function addOptionSeedUpdates(plan, sourceIndex, targetIndex, missingBySourceId) {
  const byRecordId = new Map(plan.ordinaryUpdates.updates.map(item => [item.recordId, item]));
  for (const [sourceId, missing] of missingBySourceId) {
    const target = targetIndex.bySourceId.get(sourceId);
    if (!target) continue;
    let update = byRecordId.get(target.record_id);
    if (!update) {
      update = { recordId: target.record_id, fields: {} };
      byRecordId.set(target.record_id, update);
    }
    const sourceRow = sourceIndex.byId.get(sourceId);
    for (const fieldName of new Set(missing.map(item => item.fieldName))) {
      update.fields[fieldName] = selectLabels(sourceRow[fieldName]);
    }
  }
  plan.ordinaryUpdates.updates = [...byRecordId.values()];
}

function verifyOptionValuesInBatch(baseToken, tableId, batch, sourceIdForItem, missingBySourceId, verifiedPairs) {
  const expected = new Map();
  for (const item of batch) {
    const sourceId = sourceIdForItem(item);
    for (const value of missingBySourceId.get(sourceId) || []) {
      const key = `${value.fieldName}\u0000${value.label}`;
      if (!verifiedPairs.has(key)) expected.set(key, value);
    }
  }
  if (!expected.size) return;
  const optionNames = new Map();
  for (const value of expected.values()) {
    if (!optionNames.has(value.fieldName)) optionNames.set(value.fieldName, fieldOptionNames(baseToken, tableId, value.fieldName));
  }
  for (const [key, value] of expected) {
    const options = optionNames.get(value.fieldName);
    if (!options.has(value.label)) throw new Error(`记录写入后，目标字段“${value.fieldName}”仍缺少新选项；已停止后续批次`);
    verifiedPairs.add(key);
  }
  console.log(`字段选项回读：已确认 ${expected.size} 项`);
}

function verifyAllSelectOptions(baseToken, tableId, sourceIndex, sourceFields) {
  const targetOptions = readSelectOptionIndex(baseToken, tableId, fieldList(baseToken, tableId, 'target'));
  for (const field of sourceFields) {
    if (field.type !== 'select') continue;
    const options = targetOptions.get(field.name) || new Set();
    for (const row of sourceIndex.byId.values()) {
      if (!nonEmpty(row[field.name])) continue;
      for (const label of selectLabels(row[field.name])) {
        if (!options.has(label)) throw new Error(`目标字段“${field.name}”缺少源数据选项；已停止待删除标记`);
      }
    }
  }
}

function batchWrite(operation, baseToken, tableId, items, scratch, progressName, afterBatch, onProgress) {
  let done = 0;
  for (let start = 0; start < items.length; start += 200) {
    const batch = items.slice(start, start + 200);
    const file = path.join(scratch, `${operation}-${start}.json`);
    let args;
    if (operation === 'create') {
      fs.writeFileSync(file, JSON.stringify({ create_records: batch.map(item => item.fields) }), { mode: 0o600 });
      args = ['+record-batch-create', '--base-token', baseToken, '--table-id', tableId, '--json', `@${path.basename(file)}`, '--format', 'json'];
    } else {
      const updateRecords = Object.fromEntries(batch.map(item => [item.recordId, item.fields]));
      fs.writeFileSync(file, JSON.stringify({ update_records: updateRecords }), { mode: 0o600 });
      args = ['+record-batch-update', '--base-token', baseToken, '--table-id', tableId, '--json', `@${path.basename(file)}`, '--format', 'json'];
    }
    const response = cli(args, { cwd: scratch, operation: `${progressName} 批量写入` });
    requireOk(response, `${progressName}批量写入`);
    done += batch.length;
    if (onProgress) onProgress(done);
    if (afterBatch) afterBatch(batch);
    console.log(`${progressName}：已处理 ${done}/${items.length}`);
    try { fs.unlinkSync(file); } catch {}
  }
  return done;
}

function makeLinkUpdates(sourceIndex, sourceFields, targetIndex) {
  if (!sourceFields.some(field => field.name === '父记录' && field.type === 'link')) return [];
  const result = [];
  for (const [sourceId, targetRow] of targetIndex.bySourceId) {
    if (!sourceIndex.byId.has(sourceId)) continue;
    const expectedIds = (sourceIndex.parents.get(sourceId) || []).map(parentId => {
      const parent = targetIndex.bySourceId.get(parentId);
      if (!parent) throw new Error('目标表缺少源表关联记录，已停止写入“父记录”关系');
      return parent.record_id;
    }).sort();
    const rawActual = targetRow['父记录'];
    let actualIds = [];
    if (nonEmpty(rawActual)) {
      actualIds = [...collectRefs(rawActual, targetIndex.targetRecordIds)].sort();
      if (actualIds.length === 0) throw new Error('目标表“父记录”关联结构不可识别，已停止以防关系丢失');
      if (findUnresolvedRecordIds(rawActual, targetIndex.targetRecordIds).size) throw new Error('目标表“父记录”指向当前快照之外的记录，已停止写入');
    }
    if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
      result.push({ recordId: targetRow.record_id, fields: { '父记录': expectedIds.length ? expectedIds.map(id => ({ id })) : null } });
    }
  }
  return result;
}

function makeDeletedMarkers(sourceIndex, targetIndex) {
  const updates = [];
  for (const [sourceId, targetRow] of targetIndex.bySourceId) {
    if (!sourceIndex.byId.has(sourceId) && String(targetRow['同步状态'] || '') !== '待确认删除') {
      updates.push({ recordId: targetRow.record_id, fields: { '同步状态': '待确认删除' } });
    }
  }
  return updates;
}

function verifySyncedContent(sourceIndex, sourceFields, primaryName, targetIndex, checkLinks) {
  for (const [sourceId, sourceRow] of sourceIndex.byId) {
    const targetRow = targetIndex.bySourceId.get(sourceId);
    if (!targetRow) throw new Error('目标表复核缺少源记录；已停止后续同步步骤');
    for (const field of sourceFields) {
      if (field.type === 'link' && field.name === '父记录') {
        if (!checkLinks) continue;
        const expected = (sourceIndex.parents.get(sourceId) || []).map(parentId => {
          const parent = targetIndex.bySourceId.get(parentId);
          if (!parent) throw new Error('目标表复核缺少关联记录；已停止后续同步步骤');
          return parent.record_id;
        }).sort();
        const raw = targetRow[field.name];
        const actual = nonEmpty(raw) ? [...collectRefs(raw, targetIndex.targetRecordIds)].sort() : [];
        if (nonEmpty(raw) && findUnresolvedRecordIds(raw, targetIndex.targetRecordIds).size) throw new Error('目标表关联字段指向快照之外的记录；已停止后续同步步骤');
        if (JSON.stringify(expected) !== JSON.stringify(actual)) throw new Error('目标表关联字段回读不一致；已停止后续同步步骤');
        continue;
      }
      if (!sameCell(sourceRow[field.name], targetRow[field.name], field.type)) throw new Error('目标表源字段回读不一致；已停止后续同步步骤');
    }
    if (String(targetRow['源记录ID'] ?? '') !== sourceId || String(targetRow[primaryName] ?? '') !== sourceId || String(targetRow['同步状态'] ?? '') !== '正常') {
      throw new Error('目标表同步标识回读不一致；已停止后续同步步骤');
    }
  }
}

// Excel exports multi-select cells as a space-joined string. A current option
// list alone omits retired labels and cannot distinguish every compound label.
function archiveChoiceReader(field, options, archive, source, target) {
  const known = new Set(options);
  const observed = new Map();
  function learn(labels) {
    for (const label of labels) known.add(label);
    const raw = labels.join(' ');
    const previous = observed.get(raw);
    if (previous === undefined) observed.set(raw, labels);
    else if (previous && JSON.stringify(previous) !== JSON.stringify(labels)) observed.set(raw, null);
  }
  for (const rows of [source, target, archive]) {
    for (const row of rows) {
      const value = row[field];
      if (!nonEmpty(value)) continue;
      if (Array.isArray(value) || typeof value === 'object') learn(selectLabels(value));
      else if (!/\s/u.test(String(value).trim())) known.add(String(value).trim());
    }
  }
  const maxWords = Math.max(1, ...Array.from(known, label => label.split(/\s+/u).length));
  const cache = new Map();
  return value => {
    if (typeof value === 'object') return selectLabels(value);
    const raw = String(value).trim();
    if (cache.has(raw)) return cache.get(raw);
    const words = raw.split(/\s+/u);
    if (words.length === 1) return [raw];
    const match = observed.get(raw);
    if (match) return match;
    // Count distinct segmentations, capped at two. Rebuild only a unique one.
    const ways = Array(words.length + 1).fill(0);
    const next = Array(words.length);
    ways[words.length] = 1;
    for (let i = words.length - 1; i >= 0; i--) {
      for (let j = i + 1; j <= Math.min(i + maxWords, words.length); j++) {
        if (!ways[j] || !known.has(words.slice(i, j).join(' '))) continue;
        ways[i] = Math.min(2, ways[i] + ways[j]);
        next[i] = j;
        if (ways[i] === 2) break;
      }
    }
    if (match === null || ways[0] !== 1) {
      throw new Error('历史字段「' + field + '」选项边界' + (ways[0] === 0 ? '缺少依据' : '有多种解释'));
    }
    const labels = [];
    for (let i = 0; i < words.length; i = next[i]) labels.push(words.slice(i, next[i]).join(' '));
    cache.set(raw, labels);
    return labels;
  };
}

// Feishu can render the same URL as Markdown, and multi-selects are sets.
function sameMasterCell(wanted, actual, field) {
  if (sameCell(wanted, actual, field.type)) return true;
  if (field.type === 'select') {
    const labels = value => [...new Set(selectLabels(value))].sort();
    return JSON.stringify(labels(wanted)) === JSON.stringify(labels(actual));
  }
  if (field.type !== 'text' || typeof wanted !== 'string' || typeof actual !== 'string') return false;
  const normalize = text => {
    text = text.replace(/\r\n/g, '\n');
    if (field.name === '公告链接' || field.name === '投递链接') {
      const selfLink = /^\[(https?:\/\/[^\s\]]+)\]\((https?:\/\/[^\s]+)\)$/u.exec(text);
      if (selfLink && selfLink[1] === selfLink[2]) return selfLink[2];
    }
    return text;
  };
  return normalize(wanted) === normalize(actual);
}

function runMaster(model,fields,primary,base,table,target,fullSource,options,maxRows,pageSize,scratch,checkInputs,targetOptions,sourceOptions) {
  const expected = new Map(), aliases = new Map();
  for (const entry of model.records) {
    const values = {[primary]:entry.key, 同步状态:entry.source ? '正常' : '历史归档'};
    if (entry.source) values['源记录ID']=entry.source.raw.record_id;
    for (const id of entry.aliases) {
      if (aliases.has(id)) throw new Error('源记录对应多个总表主键');
      aliases.set(id,entry.key);
    }
    for (const f of fields) {
      if (f.type==='link') continue;
      const from = f.name === '公司名称' ? '公司' : f.name;
      const live = entry.source?.raw[from], historic = entry.archive?.raw[from];
      let value = nonEmpty(live) ? live : historic;
      if (!nonEmpty(value)) continue;
      if (f.type==='select') value=nonEmpty(live) ? selectLabels(value) : options.get(f.name)(value);
      if (f.type==='datetime') {
        if (!nonEmpty(live) && typeof value==='string') {
          const parts=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value.trim());
          if (parts) value=parts[1]+'-'+parts[2].padStart(2,'0')+'-'+parts[3].padStart(2,'0')+' 00:00:00';
        }
        const encoded=writeDate(value);
        if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(encoded) || !sameCell(value,encoded,f.type)) throw new Error('时间无法无损写入');
        value=encoded;
      }
      values[f.name]=value;
    }
    if (expected.has(entry.key)) throw new Error('总表主键重复');
    expected.set(entry.key, values);
  }
  const parents=new Map();
  for (const entry of model.records) {
    const sets=entry.aliases.map(id=>(fullSource.parents.get(id)||[]).filter(parent=>retention(fullSource.byId.get(parent)?.['开始时间'])==='keep').map(parent=>{
      if (!aliases.has(parent)) throw new Error('父记录仍待核对，请保留原关联');
      return aliases.get(parent);
    })).map(list=>[...new Set(list)].sort());
    if (sets.some(set=>JSON.stringify(set)!==JSON.stringify(sets[0]))) throw new Error('重复源行的父记录不同');
    parents.set(entry.key,sets[0]||[]);
  }
  // Initial load is create-only. A retry accepts previous verified rows and
  // stops on conflicting edits rather than replacing them.
  const daily=cloudWriter || (!apply && ['daily-plan','daily-sync'].includes(process.env.FEISHU_MASTER_REQUEST));
  const changes=[];
  const businessColumns = ['公司','公司行业','招聘类型','工作地点','开始时间','截止日期','是否免笔试',
    '岗位','公告链接','投递链接','届次','学历要求','备注','公司名称'];
  function inspect(rows,collect=false) {
    const seen=new Map();
    const conflicts = new Map();
    let conflictingRows = 0;
    for (const row of rows) {
      const key=row[primary];
      if (!key && !nonEmpty(row['源记录ID']) && !nonEmpty(row['同步状态']) && fields.every(f=>!nonEmpty(row[f.name]))) continue;
      const values=expected.get(key);
      if (!values) continue;
      if (seen.has(key)) throw new Error('总表存在重复的同步主键');
      const patch={};
      let hasConflict = false;
      for (const f of fields.filter(f=>f.type!=='link')) {
        if (sameMasterCell(values[f.name],row[f.name],f)) continue;
        if (!collect || !daily || !row['源记录ID'] || row['源记录ID']!==values['源记录ID']) {
          const column = businessColumns.indexOf(f.name) + 1;
          const typeOf = v => v == null ? 'empty' : Array.isArray(v) ? 'array' : typeof v;
          const bucket = [column, f.type, typeOf(values[f.name]), typeOf(row[f.name])].join('/');
          conflicts.set(bucket, (conflicts.get(bucket) || 0) + 1);
          hasConflict = true;
          continue;
        }
        patch[f.name]=values[f.name] ?? null;
      }
      if (hasConflict) conflictingRows++;
      if (collect && row['同步状态']==='待确认删除' && values['同步状态']==='正常' &&
          row['源记录ID'] && row['源记录ID']===values['源记录ID']) {
        patch['同步状态']='正常';
        restored++;
      }
      if (Object.keys(patch).length) changes.push({recordId:row.record_id,fields:patch});
      if ((row['源记录ID']||'')!==(values['源记录ID']||'') || (patch['同步状态'] ?? row['同步状态'])!==values['同步状态']) throw new Error('总表来源标识不符');
      seen.set(key,row);
    }
    if (conflictingRows) {
      console.log(JSON.stringify({master_compare:{checked:seen.size, conflicting_rows:conflictingRows,
        by_column_type_and_value_shape:Object.fromEntries(conflicts)}}));
      throw new Error('总表业务字段与计划不符，已保留现值');
    }
    return seen;
  }
  // The retention window filters incoming jobs only. Never free capacity by
  // removing target rows. Only a known binding to a source ID can be marked.
  const markers = [];
  const protectedKeys = new Set();
  const targetKeys = new Set();
  let bound = 0, restored = 0;
  for (const row of target) {
    const key = row[primary], id = row['源记录ID'];
    if (!key) continue; // unowned and blank rows are preserved
    if (targetKeys.has(key)) throw new Error('总表存在重复的同步主键');
    targetKeys.add(key);
    if (!id || typeof id !== 'string' || typeof key !== 'string' ||
        (key !== 'source:'+id && !key.startsWith('archive:')) ||
        !['正常','待确认删除'].includes(row['同步状态'])) continue;
    bound++;
    const live = fullSource.byId.get(id);
    const status = live ? retention(live['开始时间']) : 'absent';
    if (status === 'unrecognized') throw new Error('绑定源记录日期无法识别，保留原值');
    if (status === 'keep') continue;
    if (expected.get(key)?.['源记录ID'] || aliases.has(id)) throw new Error('待确认记录的映射不一致');
    protectedKeys.add(key);
    if (!live && row['同步状态'] === '正常') {
      markers.push({recordId:row.record_id,fields:{同步状态:'待确认删除'}});
    }
  }
  // An archived job may still be projected after its linked source disappears.
  // Preserve its existing identity and payload rather than importing it again.
  for (const key of protectedKeys) expected.delete(key);
  const existing=inspect(target,true);
  const creates=[...expected].filter(([key])=>!existing.has(key)).map(([,values])=>({fields:values}));
  if (target.length+creates.length>maxRows) throw new Error('总表容量不足');
  const reread=()=>{
    const latest=tableInfo(base,table.id);
    if (latest.rev!==cursor.rev || latest.count!==cursor.count) throw new Error('最终回读前总表已变更');
    const page=readAllRows(base,latest,pageSize,'总表回读');
    requireSourceSnapshot(base,table.id,latest,page.rows,page.rev,'总表回读');
    const actual = new Set(page.rows.map(row=>row.record_id));
    if (page.rows.length !== target.length + creates.length || target.some(r=>!actual.has(r.record_id))) {
      throw new Error('总表行数或已有记录发生变化');
    }
    buildTargetIndex(page.rows);
    return {table:latest,rows:page.rows,seen:inspect(page.rows)};
  };
  // Report predefined column numbers only. Do not emit option or record values.
  let missingCells=0, invalidChoices=0;
  for (const field of fields.filter(f=>f.type==='select')) {
    const known = targetOptions.get(field.name);
    const knownSource = sourceOptions.get(field.name);
    const labels = new Set();
    let firstBatch = 0, firstBatchCells = 0, cells = 0, duplicates = 0, tooMany = 0;
    for (const [i,op] of [...creates,...changes].entries()) {
      const values = op.fields[field.name];
      if (!values) continue;
      if (new Set(values).size !== values.length) duplicates++;
      if (field.multiple===false && values.length>1) tooMany++;
      const missing = values.filter(value=>!known.has(value));
      if (!missing.length) continue;
      cells++;
      if (i<200 && i<creates.length) firstBatchCells++;
      if (!firstBatch && i<creates.length) firstBatch=Math.floor(i/200)+1;
      for (const label of missing) labels.add(label);
    }
    missingCells += cells;
    invalidChoices += tooMany + duplicates;
    console.log(JSON.stringify({option_stats:{column:businessColumns.indexOf(field.name)+1,
      multiple:typeof field.multiple==='boolean'?field.multiple:null,known:known.size,
      missing:labels.size,absent_from_both:[...labels].filter(x=>!knownSource.has(x)).length,cells,first_create_batch:firstBatch,first_batch_cells:firstBatchCells,
      repeated_cells:duplicates,too_many:tooMany}}));
  }
  // Inspect the next create batch in memory. Do not log raw labels, URLs or row identifiers.
  const batch = creates.slice(0,200);
  const optionGaps = new Set();
  let nonStringText = 0, unknownSelectCells = 0, maxTextLength = 0, maxChoices = 0;
  for (const {fields:values} of batch) {
    for (const field of fields) {
      const value = values[field.name];
      if (value == null) continue;
      if (field.type === 'text') {
        if (typeof value !== 'string') nonStringText++;
        else maxTextLength = Math.max(maxTextLength, value.length);
      }
      if (field.type === 'select') {
        maxChoices = Math.max(maxChoices, value.length);
        const missing = value.filter(label=>!targetOptions.get(field.name)?.has(label));
        if (missing.length) unknownSelectCells++;
        for (const label of missing) optionGaps.add(JSON.stringify([field.name,label]));
      }
    }
  }
  checkInputs();
  const currentTarget = tableInfo(base, table.id);
  if (currentTarget.count!==target.length || currentTarget.rev!==table.rev) throw new Error('总表在预检期间发生变化');
  console.log(JSON.stringify({next_batch:{rows:batch.length,
    bytes:Buffer.byteLength(JSON.stringify({create_records:batch.map(row=>row.fields)})),
    non_string_text:nonStringText,max_text_length:maxTextLength,max_choices:maxChoices,
    missing_options:optionGaps.size,unknown_select_cells:unknownSelectCells}}));
  const linkIds = new Set([...existing.values()].map(row=>row.record_id));
  let plannedLinks = 0;
  for (const [key, parentKeys] of parents) {
    if (!expected.has(key)) continue;
    const raw = existing.get(key)?.['父记录'];
    if (!nonEmpty(raw)) {
      if (parentKeys.length) plannedLinks++;
      continue;
    }
    const wanted = parentKeys.map(k=>existing.get(k)?.record_id).sort();
    const actual = [...collectRefs(raw, linkIds)].sort();
    if (!actual.length || findUnresolvedRecordIds(raw,linkIds).size ||
        JSON.stringify(actual)!==JSON.stringify(wanted)) throw new Error('已有父记录关联发生冲突');
  }
  const unsafeMarkers = markers.length>100 || markers.length>bound*0.05;
  const excessive = daily && (changes.length>500 || creates.length>1000 || plannedLinks>500);
  const malformedText = [...creates,...changes].some(op=>fields.some(f=>
    f.type==='text' && nonEmpty(op.fields[f.name]) && typeof op.fields[f.name]!=='string'));
  const blocked = excessive || malformedText || unsafeMarkers || missingCells>0 || invalidChoices>0 || nonStringText>0;
  // masterRows classifies without a target; its placeholder target counts are not live metrics.
  const {target_business_rows_before, target_other_rows_before, initial_projection_applicable, ...summary} = model.summary;
  console.log(JSON.stringify({master_preview:summary,matched_existing:existing.size,
    planned_create:creates.length,planned_delete:0,planned_update:changes.length,
    planned_deletion_markers:markers.length,planned_restores:restored,planned_links:plannedLinks,
    projected_rows:target.length+creates.length,unmatched_existing:target.length-existing.size,
    bound_source_rows:bound,missing_option_cells:missingCells,invalid_choices:invalidChoices,blocked}));
  if (unsafeMarkers) throw new Error('待确认删除数量超过保护阈值，未写入');
  if (excessive) throw new Error('超出每日新增、更新或关联数量保护阈值');
  if (apply && blocked) throw new Error('选择项缺失或字段不兼容，已在写入前停止');
  if (!apply) {
    if (gridMigration && (blocked||creates.length||changes.length||markers.length||plannedLinks||existing.size!==target.length)) throw Error('迁移要求无待同步变更');
    if (process.env.FEISHU_MASTER_REQUEST==='daily-sync' &&
        (blocked || creates.length || changes.length || markers.length || plannedLinks)) {
      throw new Error('写后对账存在剩余变更，请重新预检');
    }
    console.log('master_plan=success writes=0');
    return;
  }
  checkInputs();
  const liveTarget=tableInfo(base,table.id);
  if (liveTarget.rev!==table.rev || liveTarget.count!==target.length) throw new Error('总表已变更，请重新读取');
  let cursor=liveTarget;
  let previousRows=target;
  function writeChecked(operation,items,label) {
    for (let offset=0;offset<items.length;offset+=200) {
      const batch=items.slice(offset,offset+200);
      checkInputs();
      const before=tableInfo(base,table.id);
      if (before.rev!==cursor.rev || before.count!==cursor.count) throw new Error('批次前总表变更');
      const count=before.count+(operation==='create'?batch.length:0);
      try { batchWrite(operation,base,table.id,batch,scratch,label); }
      catch (err) {
        console.log(JSON.stringify({write_uncertain:true,api_code:err.apiCode||null,requested:batch.length}));
        throw new Error('写入结果未确认，停止并在下一次运行时重新对账');
      }
      // Table metadata can lag a successful write. Never retry the mutation.
      let after;
      for (const delay of [0,1000,2000,4000,8000,15000]) {
        if (delay) pause(delay);
        after=tableInfo(base,table.id);
        if (after.count===count && after.rev!==before.rev) break;
        if (after.count>count || after.count<before.count) throw new Error('批次后出现计划外行数');
      }
      if (after.count!==count || after.rev===before.rev) throw new Error('写入后总表尚未稳定');
      const page=readAllRows(base,after,pageSize,'批次核验');
      requireSourceSnapshot(base,table.id,after,page.rows,page.rev,'批次核验');
      const {byRecordId}=buildTargetIndex(page.rows);
      const old=buildTargetIndex(previousRows).byRecordId;
      const patches=new Map(batch.map(op=>[op.recordId,op.fields]));
      const changed=[];
      for (const [id,row] of old) {
        const actual=byRecordId.get(id), patch=patches.get(id);
        if (!actual || row[primary]!==actual[primary] || row['源记录ID']!==actual['源记录ID'] ||
            actual['同步状态']!==(patch?.['同步状态'] ?? row['同步状态'])) throw new Error('批次回读标识或状态异常');
        for (const f of fields) {
          if (f.type==='link') {
            const refs=v=>[...collectRefs(v,byRecordId)].sort();
            const wanted=patch?.[f.name] ?? row[f.name];
            if (JSON.stringify(refs(wanted))!==JSON.stringify(refs(actual[f.name])) ||
                (nonEmpty(wanted) && !refs(wanted).length) || findUnresolvedRecordIds(actual[f.name],byRecordId).size)
              throw new Error('批次关联回读异常');
          } else if (!sameMasterCell(patch && Object.hasOwn(patch,f.name)?patch[f.name]:row[f.name],actual[f.name],f)) {
            throw new Error('批次字段回读异常');
          }
        }
        if (patch) changed.push(actual);
      }
      if (operation==='create') {
        const fresh=page.rows.filter(row=>!old.has(row.record_id));
        const seen=inspect(fresh);
        if (seen.size!==batch.length || batch.some(item=>!seen.has(item.fields[primary]))) throw new Error('新增回读不符');
      } else if (changed.length!==batch.length) throw new Error('更新行数不符');
      previousRows=page.rows;
      cursor=after;
      console.log(JSON.stringify({batch_verified:true,operation,count:batch.length,total:after.count}));
    }
  }
  writeChecked('update',changes,'总表更新');
  writeChecked('create',creates,'总表新增');
  let verified=reread();
  if (verified.seen.size!==expected.size) throw new Error('总表业务行回读数量不符');
  function missingLinks(snapshot) {
    const ids=new Set([...snapshot.seen.values()].map(row=>row.record_id));
    const result=[];
    for (const [key,row] of snapshot.seen) {
      const wanted=parents.get(key).map(k=>snapshot.seen.get(k).record_id).sort();
      const actual=[...collectRefs(row['父记录'],ids)].sort();
      if (nonEmpty(row['父记录']) && (!actual.length || findUnresolvedRecordIds(row['父记录'],ids).size)) throw new Error('总表父记录无法无损核对');
      if (JSON.stringify(wanted)===JSON.stringify(actual)) continue;
      if (actual.length) throw new Error('已有父记录关联发生冲突');
      result.push({recordId:row.record_id,fields:{父记录:wanted.map(id=>({id}))}});
    }
    return result;
  }
  const links=missingLinks(verified);
  if (links.length) {
    checkInputs();
    if (tableInfo(base,table.id).rev!==verified.table.rev) throw new Error('总表关联写入前发生变化');
    writeChecked('update',links,'总表父记录');
    verified=reread();
    if (verified.seen.size!==expected.size || missingLinks(verified).length) throw new Error('总表关联回读不符');
  }
  checkInputs();
  // Mark last, after verifying regular writes and all parent links.
  if (markers.length) {
    const byId = new Map(verified.rows.map(row=>[row.record_id,row]));
    const original = new Map(target.map(row=>[row.record_id,row]));
    for (const {recordId} of markers) {
      const actual = byId.get(recordId), before = original.get(recordId);
      if (!actual || [primary,'源记录ID','同步状态'].some(k=>actual[k]!==before[k])) throw new Error('待确认行发生变化');
    }
    if (tableInfo(base,table.id).rev!==verified.table.rev) throw new Error('总表标记前发生变化');
    writeChecked('update',markers,'总表待确认删除标记');
    verified=reread();
    const after = new Map(verified.rows.map(row=>[row.record_id,row]));
    if (markers.some(m=>after.get(m.recordId)?.['同步状态']!=='待确认删除') ||
        verified.seen.size!==expected.size || missingLinks(verified).length) throw new Error('总表状态标记回读不符');
    checkInputs();
  }
  console.log(JSON.stringify({master_verified:true,created:creates.length,verified_business_rows:verified.seen.size,verified_managed_rows:verified.seen.size,
    verified_total_rows:verified.rows.length,deleted:0,deletion_marked:markers.length,updated:changes.length,max_rows:maxRows,remaining_rows:maxRows-verified.rows.length,parent_links_written:links.length}));
}

function appendLog(entry) {
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
  fs.appendFileSync(LOG_PATH, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 });
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value || value.startsWith('replace_with_')) throw new Error(`缺少配置 ${name}，请先填写本地 .env`);
  return value;
}

async function main() {
  loadEnv(path.join(ROOT, '.env'));
  const unlock = acquireLock();
  const startedAt = new Date().toISOString();
  const run = {
    started_at: startedAt,
    source_count: null,
    source_rev: null,
    created: 0,
    updated: 0,
    link_updates: 0,
    deletion_marked: 0,
    status: 'running',
  };
  let scratch;
  try {
    if (args.length > 1 || (args.length && !apply && !master && args[0] !== '--dry-run') || (apply && !writeAllowed)) {
      throw new Error('运行模式无效或写入未授权');
    }
    const sourceBase = requiredEnv('SOURCE_BASE_TOKEN');
    const sourceTableId = requiredEnv('SOURCE_TABLE_ID');
    const targetBase = requiredEnv('TARGET_BASE_TOKEN');
    const targetTableId = requiredEnv('TARGET_TABLE_ID');
    if (sourceTableId === targetTableId) throw new Error('源表与目标表 ID 相同');
    const maxRows = Number(process.env.TARGET_MAX_ROWS || '20000');
    const pageSize = Number(process.env.PAGE_SIZE || '2000');
    if (!Number.isInteger(maxRows) || maxRows < 1) throw new Error('TARGET_MAX_ROWS 配置无效');
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 2000) throw new Error('PAGE_SIZE 配置必须为 1 至 2000 的整数');

    const sourceTableBefore = tableInfo(sourceBase, sourceTableId);
    let targetTableBefore = tableInfo(targetBase, targetTableId);
    for (const table of [sourceTableBefore, targetTableBefore]) {
      if (!Number.isSafeInteger(table.count) || table.count < 0 || !Number.isSafeInteger(table.rev)) throw new Error('表元数据无效');
    }
    run.source_count = sourceTableBefore.count;
    run.source_rev = sourceTableBefore.rev;
    const sourceFields = fieldList(sourceBase, sourceTableId, 'source').filter(f => !master || !gridIgnored.has(f.name));
    const targetFields = fieldList(targetBase, targetTableId, 'target');
    if (apply && !master && targetTableBefore.name === '招聘岗位总表') throw new Error('招聘岗位总表请使用日期筛选后的总表导入模式');
    const schema = validateSchema(sourceFields, resolvePrimary(targetBase, targetTableId, targetFields));

    const sourceRead = readAllRows(sourceBase, sourceTableBefore, pageSize, '源表');
    requireSourceSnapshot(sourceBase, sourceTableId, sourceTableBefore, sourceRead.rows, sourceRead.rev, '源表');
    const fullSource = buildSourceIndex(sourceRead.rows);
    let targetRead = readAllRows(targetBase, targetTableBefore, pageSize, '目标表');
    requireSourceSnapshot(targetBase, targetTableId, targetTableBefore, targetRead.rows, targetRead.rev, '目标表');
    let targetIndex = buildTargetIndex(targetRead.rows);
    let sourceIndex = fullSource;
    let archiveBefore;
    if (master || process.env.FEISHU_HISTORY_MODE === 'true' || process.env.FEISHU_HISTORY_TABLE_ID) {
      if (apply && !master) throw new Error('历史总表首次导入须使用 --master-apply');
      const historyId = requiredEnv('FEISHU_HISTORY_TABLE_ID');
      if (historyId === targetTableId || historyId === sourceTableId) throw new Error('历史快照必须是独立表');
      archiveBefore = tableInfo(targetBase, historyId);
      const historyFields = fieldList(targetBase, historyId, 'archive');
      for (const fields of [sourceFields, historyFields]) {
        for (const name of ['公司','岗位','开始时间','公告链接','投递链接']) {
          if (!fields.some(f => f.name === name)) throw new Error('历史对照必需列缺失');
        }
      }
      const archive = readAllRows(targetBase, archiveBefore, pageSize, '历史快照');
      requireSourceSnapshot(targetBase, historyId, archiveBefore, archive.rows, archive.rev, '历史快照');
      if (master) {
        if (targetTableBefore.name !== '招聘岗位总表') throw new Error('目标名称与招聘岗位总表不符');
        if (['daily-plan','daily-sync'].includes(process.env.FEISHU_MASTER_REQUEST) &&
            (sourceTableBefore.name!=='秋招&春招汇总' || archiveBefore.name!=='招聘历史快照｜2026-09' ||
             schema.primaryName!=='同步主键')) throw new Error('同步表身份不符合预期');
        if (schema.companyIndex) checkGridKeys(targetRead.rows);
        const {masterRows} = await import('./history.mjs');
        const model = masterRows(archive.rows,sourceRead.rows,targetRead.rows,schema.primaryName);
        console.log(JSON.stringify({master_snapshot:{
          source_rows:sourceRead.rows.length, target_rows:targetRead.rows.length,
          archive_rows:archive.rows.length, archive_latest:model.cutoff,
          source_name_ok:sourceTableBefore.name==='秋招&春招汇总',
          archive_name_ok:archiveBefore.name==='招聘历史快照｜2026-09',
          target_name_ok:targetTableBefore.name==='招聘岗位总表',
          target_limits:targetLimitEvidence(targetBase,targetTableId,targetTableBefore.limits)
        }}));
        if (model.summary.history.raw_rows !== Number(requiredEnv('FEISHU_HISTORY_EXPECTED_ROWS')) ||
            model.summary.history.raw_rows === 0 || !sourceRead.rows.length ||
            model.cutoff !== requiredEnv('FEISHU_HISTORY_EXPECTED_CUTOFF')) {
          throw new Error('历史档案行数或截止日不符');
        }
        const snap = () => {
          const src = tableInfo(sourceBase,sourceTableId), hist = tableInfo(targetBase,historyId);
          if (src.rev!==sourceTableBefore.rev || hist.rev!==archiveBefore.rev ||
              src.count!==sourceTableBefore.count || hist.count!==archiveBefore.count) throw new Error('源表或归档发生变化，请重新核对');
        };
        scratch = fs.mkdtempSync(path.join(os.tmpdir(),'depin-master-'));
        const sourceOptions = readSelectOptionIndex(sourceBase, sourceTableId, sourceFields);
        const targetOptions = readSelectOptionIndex(targetBase, targetTableId, targetFields);
        const choices = new Map();
        for (const [field, labels] of sourceOptions) {
          choices.set(field, archiveChoiceReader(field, [...labels, ...targetOptions.get(field)],
            archive.rows, sourceRead.rows, targetRead.rows));
        }
        // Display is derived from the same resolved company, including archive fallback.
        const synced = schema.companyIndex ? [...sourceFields, schema.targetByName.get('公司名称')] : sourceFields;
        runMaster(model,synced,schema.primaryName,targetBase,targetTableBefore,targetRead.rows,
          fullSource,choices,maxRows,pageSize,scratch,snap,targetOptions,sourceOptions);
        if (gridMigration) {
          let stage='guard';
          const report=data=>console.log(JSON.stringify({migration:stage,...data}));
          const guard=ok=>{if(!ok)throw Error('guard');};
          try {
            guard(!apply && schema.primaryName==='同步主键' && !schema.companyIndex && process.env.GITHUB_ACTIONS==='true' &&
              process.env.GITHUB_REPOSITORY==='10yearnowoman/super-depin' && process.env.GITHUB_EVENT_NAME==='push' &&
              process.env.GITHUB_REF==='refs/heads/cursor/feishu-history-check-dfad' && process.env.GITHUB_RUN_ATTEMPT==='1' &&
              process.env.GITHUB_WORKFLOW_REF==='10yearnowoman/super-depin/.github/workflows/feishu-sync.yml@refs/heads/cursor/feishu-history-check-dfad' &&
              process.env.FEISHU_GRID_PARENT==='35f38e55fe1565363e5d26c2b3b447f341d38de5' && process.env.FEISHU_MASTER_REQUEST==='daily-plan' &&
              targetBase!==sourceBase && targetTableBefore.count===10730 && targetIndex.bySourceId.size===10681 &&
              targetRead.rows.every(r=>typeof r.公司==='string'&&r.公司.trim()&&r.公司!==r.同步主键) &&
              targetFields.length===21 && targetFields.every(f=>!['同步键','公司名称'].includes(f.name)));
            checkGridKeys(targetRead.rows);
            const original=targetIndex.byRecordId;
            const columns=targetFields.map(f=>f.name);
            const id=f=>f?.id??f?.field_id;
            const field=(name,cols=targetFields)=>cols.find(f=>f.name===name);
            const approved=['招聘亮点','标记','薪资'];
            guard(approved.every(name=>field(name)?.type==='text'&&targetRead.rows.every(r=>!nonEmpty(r[name]))));
            const request=(op,args,writer=false)=> {
              guard(['+field-get','+field-update','+field-create','+field-delete','+record-batch-update'].includes(op) &&
                    (writer === (op!=='+field-get')));
              const response=runCli(['base',op,'--base-token',targetBase,'--table-id',targetTableId,...args,'--format','json'],
                {writer,cwd:scratch,operation:'总表迁移'});
              guard(response.ok===true);
              return response.data;
            };
            let cursor=targetTableBefore;
            const info=()=>{
              const t=tableInfo(targetBase,targetTableId);
              guard(t.name==='招聘岗位总表'&&t.id===targetTableId&&t.count===10730&&Number.isSafeInteger(t.rev));
              return t;
            };
            const stable=()=>guard(info().rev===cursor.rev);
            function plain(f){
              guard(f?.type==='text'&&/^fld[a-zA-Z0-9_-]+$/.test(id(f)));
              const d=request('+field-get',['--field-id',id(f)]).field;
              const extra=Object.keys(d).filter(k=>!['id','field_id','name','type','primary','is_primary'].includes(k)&&nonEmpty(d[k]));
              const safeKeys=['style','default_value','multiple','description','property','ui_type','is_hidden','is_index','formatter','is_unique','is_required','is_multiple','is_record_title','is_extend','is_disabled','is_system','is_deleted','data_type','options','is_readonly','read_only','is_auto_number','is_formula','is_link','is_lookup','extend','is_computed','is_locked','is_synced'];
              const unknown=extra.filter(k=>!safeKeys.includes(k));
              report({metadata:extra.filter(k=>safeKeys.includes(k)),unknown:unknown.length,empty_objects:extra.filter(k=>typeof d[k]==='object'&&!Object.keys(d[k]).length).length});
              guard(id(d)===id(f)&&d.name===f.name&&d.type==='text'&&extra.every(k=>
                (['multiple','is_multiple','is_unique','is_required','is_hidden','is_locked','is_readonly'].includes(k)&&d[k]===false)||
                k==='style'||(['property','description','default_value'].includes(k)&&typeof d[k]==='object'&&Object.keys(d[k]).length===0)));
              return d.style;
            }
            const keyField=field('同步主键');
            stage='schema';
            for(const f of [keyField,...approved.map(n=>field(n))])plain(f);
            const baseNames=columns.filter(n=>n!=='同步主键'&&!approved.includes(n)&&n!=='父记录');
            const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)||(!nonEmpty(a)&&!nonEmpty(b));
            const links=v=>[...collectRefs(v,original)].sort();
            function verify(r,k,display,complete){
              const old=original.get(r.record_id);
              guard(old&&r[k]===old.同步主键&&r[display]===(complete?old.公司:old.同步主键));
              guard(baseNames.every(n=>same(old[n],r[n]))&&same(links(old.父记录),links(r.父记录))&&!findUnresolvedRecordIds(r.父记录,original).size);
              guard(approved.every(n=>!nonEmpty(r[n])));
            }
            function full(k,display,complete){
              stable();
              const page=readAllRows(targetBase,cursor,pageSize,'总表迁移核验');
              requireSourceSnapshot(targetBase,targetTableId,cursor,page.rows,page.rev,'总表迁移核验');
              guard(buildTargetIndex(page.rows).byRecordId.size===original.size);
              for(const r of page.rows)verify(r,k,display,complete);
              report({full_verified:page.rows.length});
            }
            function fresh(){
              const fields=fieldList(targetBase,targetTableId,'target');
              guard(new Set(fields.map(id)).size===fields.length && new Set(fields.map(f=>f.name)).size===fields.length);
              return fields;
            }
            function schemaChange(op,args){
              stable();
              request(op,args,true);
              pause(3500);
              cursor=info();
              return fresh();
            }
            const rename=(f,name)=>{
              const style=plain(f);
              const fs=schemaChange('+field-update',['--field-id',id(f),'--json',JSON.stringify({name,type:'text',style}),'--yes']);
              const result=field(name,fs);
              guard(id(result)===id(f)&&!field(f.name,fs));
              guard(JSON.stringify(plain(result))===JSON.stringify(style));
              return result;
            };
            snap();stable();
            stage='reserve';
            let tmp;
            try {
              const cols=schemaChange('+field-create',['--json',JSON.stringify({name:'同步键',type:'text'})]);
              tmp=field('同步键',cols);
              guard(cols.length===22&&tmp&&!targetFields.some(f=>id(f)===id(tmp)));
            } catch(err) {
              if(err.apiCode!==99991672)throw err;
              stable();
              guard(!field('同步键',fresh()));
              stage='reuse-verified-empty';
              tmp=rename(field('招聘亮点'),'同步键');
            }
            plain(tmp);
            report({ready:true});
            function copy(name,displayMode) {
              let done=0,batches=0;
              while(done<targetRead.rows.length){
                const batch=targetRead.rows.slice(done,done+(done?200:1)), ids=batch.map(r=>r.record_id);
                const patches=Object.fromEntries(batch.map(r=>[r.record_id,{[name]:displayMode?r.公司:r.同步主键}]));
                const file=path.join(scratch,'projection.json');
                fs.writeFileSync(file,JSON.stringify({update_records:patches}),{mode:0o600,flag:'wx'});
                stable();
                request('+record-batch-update',['--json','@projection.json'],true);
                fs.unlinkSync(file);
                let after;
                for(const wait of [200,600,1200,2500,5000,10000]){
                  pause(wait);after=info();
                  if(after.rev!==cursor.rev)break;
                }
                guard(after.rev!==cursor.rev);cursor=after;
                const manifest=cli(['+record-get','--base-token',targetBase,'--table-id',targetTableId,'--json',JSON.stringify({record_id_list:ids}),
                  '--format','ndjson','--output','verification.ndjson','--overwrite'],{cwd:scratch,operation:'核验迁移记录'});
                const rows=parseRowsFile(path.join(scratch,'verification.ndjson'));
                const found=buildTargetIndex(rows).byRecordId;
                guard(manifest.table_id===targetTableId && (manifest.rev==null||Number(manifest.rev)===cursor.rev) &&
                  found.size===batch.length && ids.every(i=>found.has(i)));
                for(const r of rows)verify(r,displayMode?'同步主键':'同步键',displayMode?'公司名称':'同步主键',displayMode);
                done+=ids.length;report({batch:++batches,verified:done});
              }
            }
            stage='copy-keys';copy('同步键',false);
            stage='confirm-keys';full('同步键','同步主键',false);
            stage='rename-index';
            const visible=rename(keyField,'公司名称');
            stage='rename-key';
            const identity=rename(tmp,'同步主键');
            const resolved=resolvePrimary(targetBase,targetTableId,fresh());
            guard(id(resolved.find(f=>f.primary||f.is_primary))===id(visible)&&id(field('同步主键',resolved))===id(identity));
            stage='before-display';full('同步主键','公司名称',false);
            stage='display';copy('公司名称',true);
            stage='confirm-display';full('同步主键','公司名称',true);
            stage='empty-columns';
            let removed=0;
            for(const name of approved){
              if(id(field(name))===id(tmp))continue;
              const f=field(name,fresh());
              guard(f&&id(f)===id(field(name))&&id(f)!==id(visible)&&id(f)!==id(identity)&&targetRead.rows.every(r=>!nonEmpty(r[name])));
              plain(f);
              try{
                const cols=schemaChange('+field-delete',['--field-id',id(f),'--yes']);
                guard(!cols.some(v=>id(v)===id(f)||v.name===name));
                removed++;
                full('同步主键','公司名称',true);
              }catch(err){
                if(err.apiCode!==99991672)throw err;
                report({permission:err.apiCode});break;
              }
            }
            stage='finished';
            const current=fresh();
            guard(validateSchema(sourceFields,resolvePrimary(targetBase,targetTableId,current)).companyIndex);
            report({removed,remaining_empty:approved.filter(n=>field(n,current)).length,preserved_mark:id(field('标记 (1)',current))===id(field('标记 (1)')),rows:cursor.count});
          }catch(err){report({stopped:true,code:err.apiCode||0,line:err.stack?.match(/sync\.mjs:(\d+)/)?.[1]||null});throw Error('迁移已停止，请核对状态');}
        }

        return;
      }
      const { historyPlan } = await import('./history.mjs');
      const {selected, summary} = historyPlan(archive.rows, sourceRead.rows, targetRead.rows);
      console.log(JSON.stringify({history_plan:summary}));
      if (summary.archive_rows !== Number(requiredEnv('FEISHU_HISTORY_EXPECTED_ROWS')) ||
          summary.cutoff !== requiredEnv('FEISHU_HISTORY_EXPECTED_CUTOFF')) {
        throw new Error('历史表与导入前核对的行数或最晚日期不一致');
      }
      sourceIndex = buildSourceIndex(selected);
    }
    let plan = makePlan(sourceIndex, sourceFields, schema.primaryName, targetIndex, targetTableBefore.count, maxRows);
    const targetOptionIndex = readSelectOptionIndex(targetBase, targetTableId, targetFields);
    const missingBySourceId = findMissingSelectValues(sourceIndex, sourceFields, targetOptionIndex);
    addOptionSeedUpdates(plan, sourceIndex, targetIndex, missingBySourceId);
    const sourceByTargetRecordId = new Map([...targetIndex.bySourceId].map(([sourceId, row]) => [row.record_id, sourceId]));
    prioritizeOptionRows(plan.creates, item => item.sourceId, missingBySourceId);
    prioritizeOptionRows(plan.ordinaryUpdates.updates, item => sourceByTargetRecordId.get(item.recordId), missingBySourceId);
    const verifiedOptionPairs = new Set();
    const updateOptionVerifier = batch => verifyOptionValuesInBatch(
      targetBase, targetTableId, batch, item => sourceByTargetRecordId.get(item.recordId), missingBySourceId, verifiedOptionPairs,
    );
    const createOptionVerifier = batch => verifyOptionValuesInBatch(
      targetBase, targetTableId, batch, item => item.sourceId, missingBySourceId, verifiedOptionPairs,
    );
    const missingOptionCount = new Set([...missingBySourceId.values()].flat().map(item => `${item.fieldName}\u0000${item.label}`)).size;

    const { creates, ordinaryUpdates } = plan;
    run.planned_create = creates.length;
    run.planned_update = ordinaryUpdates.updates.length;
    run.parent_link_cells = sourceIndex.linkedCells;
    console.log(`候选计划：源表 ${sourceIndex.byId.size} 条，已映射 ${targetIndex.bySourceId.size} 条，待新增 ${creates.length} 条，待更新 ${ordinaryUpdates.updates.length} 条，新增选择项 ${missingOptionCount} 项，待处理关联 ${sourceIndex.linkedCells} 条。`);

    const markers = makeDeletedMarkers(fullSource, targetIndex);
    // Temporary IDs never leave the planning stage. New parents have no real target ID yet.
    const preview = buildTargetIndex([...targetRead.rows, ...creates.map(({ sourceId }, i) => ({
      record_id: 'preview-' + i, '源记录ID': sourceId,
    }))]);
    const linkCount = makeLinkUpdates(sourceIndex, sourceFields, preview).length;
    let ambiguousClears = 0;
    let lossyDates = 0;
    for (const [id, row] of sourceIndex.byId) {
      const target = targetIndex.bySourceId.get(id);
      for (const field of sourceFields) {
        const value = row[field.name];
        if (!Object.hasOwn(row, field.name) && nonEmpty(target?.[field.name])) ambiguousClears++;
        if (field.type === 'datetime' && nonEmpty(value) && !sameCell(value, writeDate(value), 'datetime')) lossyDates++;
      }
    }
    const blocked = !fullSource.byId.size || markers.length > 100 ||
      markers.length > targetIndex.bySourceId.size * 0.05 || ambiguousClears > 0 || lossyDates > 0;
    Object.assign(run, {
      mode: apply ? 'apply' : 'dry-run', planned_link_updates: linkCount,
      planned_deletion_markers: markers.length, missing_select_options: missingOptionCount,
      ambiguous_clears: ambiguousClears, lossy_dates: lossyDates, blocked,
      target_count: targetRead.rows.length, mapped_rows: targetIndex.bySourceId.size,
      projected_rows: targetRead.rows.length + creates.length, max_rows: maxRows,
    });
    const sourceBeforeWrite = tableInfo(sourceBase, sourceTableId);
    if (sourceBeforeWrite.rev !== sourceTableBefore.rev || sourceBeforeWrite.count !== sourceTableBefore.count) {
      throw new Error('源表在预检后发生变化，已停止记录写入；下次运行会重新取完整快照');
    }
    const targetBeforeWrite = tableInfo(targetBase, targetTableId);
    if (targetBeforeWrite.rev !== targetTableBefore.rev || targetBeforeWrite.count !== targetTableBefore.count) {
      throw new Error('目标表在预检后发生变化，已停止写入以避免覆盖其他用户的修改');
    }

    console.log(JSON.stringify(run));
    if (blocked) throw new Error('预检拦截：源表为空、删除过多、字段缺失或日期精度不兼容');
    if (!apply) {
      appendLog({ ...run, status: 'planned', finished_at: new Date().toISOString() });
      console.log('dry_run=success writes=0');
      return;
    }
    if (archiveBefore && tableInfo(targetBase, archiveBefore.id).rev !== archiveBefore.rev) {
      throw new Error('历史表在预检期间发生变化');
    }
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'depin-feishu-write-'));
    if (ordinaryUpdates.updates.length) {
      batchWrite('update', targetBase, targetTableId, ordinaryUpdates.updates, scratch, '更新源记录', updateOptionVerifier, done => { run.updated = done; });
    }
    if (creates.length) {
      batchWrite('create', targetBase, targetTableId, creates, scratch, '新增源记录', createOptionVerifier, done => { run.created = done; });
    }

    verifyAllSelectOptions(targetBase, targetTableId, sourceIndex, sourceFields);

    const targetAfterWrite = tableInfo(targetBase, targetTableId);
    const finalTargetRead = readAllRows(targetBase, targetAfterWrite, pageSize, '目标表复核');
    requireSourceSnapshot(targetBase, targetTableId, targetAfterWrite, finalTargetRead.rows, finalTargetRead.rev, '目标表复核');
    const finalTargetIndex = buildTargetIndex(finalTargetRead.rows);
    for (const sourceId of sourceIndex.byId.keys()) {
      if (!finalTargetIndex.bySourceId.has(sourceId)) throw new Error('新增后复核发现目标表缺少源记录；已保留数据，后续运行会补齐');
    }
    verifySyncedContent(sourceIndex, sourceFields, schema.primaryName, finalTargetIndex, false);

    const linkUpdates = makeLinkUpdates(sourceIndex, sourceFields, finalTargetIndex);
    if (linkUpdates.length) batchWrite('update', targetBase, targetTableId, linkUpdates, scratch, '同步父记录关联', undefined, done => { run.link_updates = done; });
    let verifiedTargetIndex = finalTargetIndex;
    if (linkUpdates.length) {
      const targetAfterLinks = tableInfo(targetBase, targetTableId);
      const verifiedRead = readAllRows(targetBase, targetAfterLinks, pageSize, '关联复核');
      requireSourceSnapshot(targetBase, targetTableId, targetAfterLinks, verifiedRead.rows, verifiedRead.rev, '关联复核');
      verifiedTargetIndex = buildTargetIndex(verifiedRead.rows);
    }
    verifySyncedContent(sourceIndex, sourceFields, schema.primaryName, verifiedTargetIndex, true);
    const sourceBeforeDeleteMark = tableInfo(sourceBase, sourceTableId);
    if (sourceBeforeDeleteMark.rev !== sourceTableBefore.rev || sourceBeforeDeleteMark.count !== sourceTableBefore.count) {
      throw new Error('源表在同步期间发生变化，已跳过待删除标记；下次运行会重新取完整快照');
    }
    const deletionMarkers = makeDeletedMarkers(fullSource, verifiedTargetIndex);
    if (deletionMarkers.length !== markers.length || deletionMarkers.some((item, i) => item.recordId !== markers[i].recordId)) {
      throw new Error('待确认删除计划变化，已停止');
    }
    if (deletionMarkers.length) batchWrite('update', targetBase, targetTableId, deletionMarkers, scratch, '标记待确认删除', undefined, done => { run.deletion_marked = done; });

    if (deletionMarkers.length) {
      const table = tableInfo(targetBase, targetTableId);
      const read = readAllRows(targetBase, table, pageSize, '删除标记复核');
      requireSourceSnapshot(targetBase, targetTableId, table, read.rows, read.rev, '删除标记复核');
      const index = buildTargetIndex(read.rows);
      for (const { recordId } of deletionMarkers) {
        if (index.byRecordId.get(recordId)?.['同步状态'] !== '待确认删除') throw new Error('删除标记复核失败');
      }
    }
    run.status = 'success';
    run.finished_at = new Date().toISOString();
    run.source_count = sourceIndex.byId.size;
    run.source_rev = sourceRead.rev;
    run.target_count_after = targetAfterWrite.count;
    run.changed_cells = ordinaryUpdates.changedCells;
    run.error = null;
    appendLog(run);
    console.log(`同步成功：新增 ${run.created}，更新 ${run.updated}，关联更新 ${run.link_updates}，待确认删除 ${run.deletion_marked}。`);
  } catch (err) {
    run.status = 'error';
    run.finished_at = new Date().toISOString();
    run.error = safeError(err);
    appendLog(run);
    console.error(`同步停止：${run.error}`);
    process.exitCode = 1;
  } finally {
    if (scratch) { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} }
    unlock();
  }
}

main();
