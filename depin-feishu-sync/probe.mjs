#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function safeCode(value) {
  const text = String(value ?? '');
  return /^[A-Za-z0-9_.:-]{1,64}$/.test(text) ? text : 'api_error';
}

function invoke(args, label, cwd) {
  const result = spawnSync(process.env.LARK_CLI || 'lark-cli', ['base', ...args, '--as', 'user'], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 2 * 1024 * 1024,
    env: process.env,
  });
  if (result.error || result.status !== 0) {
    const status = Number.isInteger(result.status) ? String(result.status) : 'spawn';
    throw new Error(label + ' failed (exit ' + status + ')');
  }
  let value;
  try {
    value = JSON.parse(result.stdout);
  } catch {
    throw new Error(label + ' returned an invalid response');
  }
  return value;
}

function requireOk(response, label) {
  if (!response || response.ok !== true) {
    const code = response?.error?.type || response?.code || 'api_error';
    throw new Error(label + ' failed (' + safeCode(code) + ')');
  }
  return response.data;
}

const baseToken = process.env.SOURCE_BASE_TOKEN || '';
const tableId = process.env.SOURCE_TABLE_ID || '';
if (!baseToken || !tableId) throw new Error('SOURCE_BASE_TOKEN or SOURCE_TABLE_ID is missing');

const tableData = requireOk(
  invoke(['+table-list', '--base-token', baseToken, '--format', 'json'], 'table-list'),
  'table-list'
);
const table = Array.isArray(tableData?.tables) ? tableData.tables.find((item) => item.id === tableId) : null;
if (!table) throw new Error('Configured source table was not returned by table-list');
const total = Number(table.records_count);
if (!Number.isSafeInteger(total) || total < 0) throw new Error('Source record count is invalid');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'depin-feishu-probe-'));
try {
  const outputName = 'records.ndjson';
  const manifest = invoke([
    '+record-list',
    '--base-token', baseToken,
    '--table-id', tableId,
    '--limit', '10',
    '--offset', '0',
    '--format', 'ndjson',
    '--output', outputName,
    '--overwrite',
  ], 'record-list', scratch);

  if (!manifest || manifest.table_id !== tableId || typeof manifest.has_more !== 'boolean') {
    throw new Error('Record page metadata is incomplete');
  }
  if (!Number.isFinite(Number(manifest.rev))) throw new Error('Record page revision is missing');

  const rowsPath = path.join(scratch, outputName);
  if (!fs.existsSync(rowsPath)) throw new Error('Record page file was not created');
  const content = fs.readFileSync(rowsPath, 'utf8');
  const lines = content.trim() ? content.trim().split(/\r?\n/) : [];
  for (const line of lines) {
    try {
      JSON.parse(line);
    } catch {
      throw new Error('Record page contains invalid JSON');
    }
  }

  if (lines.length !== Number(manifest.records_count)) {
    throw new Error('Record page count does not match its metadata');
  }
  const expected = Math.min(10, total);
  if (lines.length !== expected) throw new Error('Record page count does not match the requested sample size');
  if (total > 10 && (!manifest.has_more || Number(manifest.next_offset) !== lines.length)) {
    throw new Error('Pagination metadata did not indicate a valid next page');
  }
  if (total <= 10 && manifest.has_more) throw new Error('Pagination metadata exceeded the table record count');

  console.log('source_table_records=' + total);
  console.log('sample_read=' + lines.length);
  console.log('pagination_supported=' + (total > 10 && manifest.has_more ? 'true' : 'not_applicable'));
  console.log('read_only_probe=success');
  console.log('probe_completed_at=' + new Date().toISOString());
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
