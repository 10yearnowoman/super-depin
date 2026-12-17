#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

process.umask(0o077);

const MAGIC = Buffer.from('DEPIN-LARK-AUTH-STATE\\0v1\\0', 'utf8');
const MAX_ARCHIVE_BYTES = 16 * 1024 * 1024;

function requireKey() {
  const value = process.env.LARK_AUTH_STATE_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('LARK_AUTH_STATE_KEY must be a 64-character hexadecimal GitHub Actions Secret');
  }
  return Buffer.from(value, 'hex');
}

function run(command, args, operation, timeout = 60000) {
  const result = spawnSync(command, args, {
    stdio: 'ignore',
    windowsHide: true,
    timeout,
  });
  if (result.error || result.status !== 0) {
    throw new Error(operation);
  }
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'depin-lark-state-'));
}

// v1.0.99 Linux keeps config.json and its keychain in different roots.
// Validate only the bindings and files. Never decode or print the CLI's tokens.
function validateSession(root) {
  try {
    const regular = (name, directory = false) => {
      const stat = fs.lstatSync(path.join(root, name));
      if (directory ? !stat.isDirectory() : (!stat.isFile() || stat.nlink !== 1 || !stat.size)) throw new Error();
      return stat;
    };
    for (const dir of ['.', 'config', 'data', 'data/lark-cli']) regular(dir, true);
    regular('config/config.json');
    const { apps } = JSON.parse(fs.readFileSync(path.join(root, 'config/config.json'), 'utf8'));
    if (!Array.isArray(apps) || apps.length !== 1) throw new Error();
    const { appId, appSecret, brand, users } = apps[0];
    if (brand !== 'feishu' || !/^cli_[a-zA-Z0-9_-]+$/.test(appId) ||
        appSecret?.source !== 'keychain' || appSecret.id !== 'appsecret:' + appId ||
        !Array.isArray(users) || users.length !== 1 || !/^ou_[a-zA-Z0-9_-]+$/.test(users[0].userOpenId)) throw new Error();
    if (regular('data/lark-cli/master.key').size !== 32) throw new Error();
    regular('data/lark-cli/appsecret_' + appId + '.enc');
    regular('data/lark-cli/' + appId + '_' + users[0].userOpenId + '.enc');
    for (const name of fs.readdirSync(path.join(root, 'data/lark-cli'), {recursive:true})) {
      const file = 'data/lark-cli/' + name;
      regular(file, fs.lstatSync(path.join(root, file)).isDirectory());
    }
  } catch {
    throw new Error('Missing or unsafe v1.0.99 Linux session. Refusing incomplete state.');
  }
}

function seal(sourceDir, outputPath, session = false) {
  const key = requireKey();
  const source = path.resolve(sourceDir);
  const output = path.resolve(outputPath);
  if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
    throw new Error('OAuth state directory is unavailable');
  }
  const temporary = makeTempDir();
  const archive = path.join(temporary, 'state.tar.gz');
  try {
    if (session) validateSession(source);
    const entries = session ? ['config/config.json', 'data/lark-cli'] : ['.'];
    run('tar', ['-czf', archive, '-C', source, ...entries], 'Could not archive the lark-cli OAuth state');
    const plaintext = fs.readFileSync(archive);
    if (plaintext.length > MAX_ARCHIVE_BYTES) throw new Error('OAuth state archive exceeds the safe size limit');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    fs.mkdirSync(path.dirname(output), { recursive: true, mode: 0o700 });
    fs.writeFileSync(output, Buffer.concat([MAGIC, iv, ciphertext, cipher.getAuthTag()]), { mode: 0o600 });
    console.log('OAuth state encrypted for Actions cache');
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function open(inputPath, destinationDir) {
  const key = requireKey();
  const input = fs.readFileSync(path.resolve(inputPath));
  const minSize = MAGIC.length + 12 + 16;
  if (input.length < minSize || !input.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Encrypted OAuth state has an invalid format');
  }
  const destination = path.resolve(destinationDir);
  fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
  if (fs.readdirSync(destination).length !== 0) {
    throw new Error('OAuth state restore destination is not empty');
  }
  const temporary = makeTempDir();
  const archive = path.join(temporary, 'state.tar.gz');
  try {
    const ivStart = MAGIC.length;
    const iv = input.subarray(ivStart, ivStart + 12);
    const tag = input.subarray(input.length - 16);
    const ciphertext = input.subarray(ivStart + 12, input.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    let plaintext;
    try {
      plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new Error('Could not authenticate encrypted OAuth state');
    }
    if (plaintext.length > MAX_ARCHIVE_BYTES) throw new Error('OAuth state archive exceeds the safe size limit');
    fs.writeFileSync(archive, plaintext, { mode: 0o600 });
    run('tar', ['-xzf', archive, '-C', destination, '--no-same-owner', '--no-same-permissions'], 'Could not restore the lark-cli OAuth state');
    console.log('OAuth state restored');
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function openVerificationPage(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Feishu OAuth verification URL was invalid'); }
  const allowedHosts = new Set(['accounts.feishu.cn', 'open.feishu.cn', 'accounts.larksuite.com', 'open.larksuite.com']);
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password || !allowedHosts.has(parsed.hostname)) {
    throw new Error('Feishu OAuth verification URL was not an approved official host');
  }
  const env = { ...process.env, DEPIN_FEISHU_VERIFICATION_URL: parsed.href };
  delete env.LARK_AUTH_STATE_KEY;
  delete env.LARK_AUTH_STATE_BLOB;
  let command;
  let args;
  if (process.env.CODESPACES === 'true' && path.isAbsolute(process.env.BROWSER || '') && fs.existsSync(process.env.BROWSER)) {
    command = process.env.BROWSER;
    args = [parsed.href];
  } else if (process.env.WSL_DISTRO_NAME || process.platform === 'win32') {
    command = 'powershell.exe';
    args = ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:DEPIN_FEISHU_VERIFICATION_URL'];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = [parsed.href];
  } else {
    command = 'xdg-open';
    args = [parsed.href];
  }
  const opened = spawnSync(command, args, { stdio: 'ignore', windowsHide: true, timeout: 15000, env });
  if (opened.error || opened.status !== 0) {
    throw new Error('Could not open the official Feishu authorization page locally');
  }
}

function login(cliPath) {
  if (process.env.GITHUB_ACTIONS === 'true') {
    throw new Error('Device authorization is disabled on GitHub Actions; no authorization URL was printed');
  }
  // Explicit scopes avoid the CLI's all-domain default. v1.0.99 adds offline_access.
  const readScopes = 'base:table:read base:field:read base:record:read';
  const env = { ...process.env };
  delete env.LARK_AUTH_STATE_KEY;
  delete env.LARK_AUTH_STATE_BLOB;
  const initiated = spawnSync(cliPath, ['auth', 'login', '--scope', readScopes, '--no-wait', '--json'], {
    env, encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 1024 * 1024,
  });
  if (initiated.error || initiated.status !== 0) {
    throw new Error('Could not initiate official Feishu user OAuth');
  }
  let response;
  try { response = JSON.parse(initiated.stdout); } catch { throw new Error('Feishu OAuth initialization response was invalid'); }
  const deviceCode = response.device_code;
  const verificationUrl = response.verification_url || response.verification_url_complete || response.verification_uri_complete;
  if (!deviceCode || !verificationUrl) throw new Error('Feishu OAuth response did not include a device verification URL');
  openVerificationPage(verificationUrl);
  const completed = spawnSync(cliPath, ['auth', 'login', '--device-code', deviceCode, '--json'], {
    env, encoding: 'utf8', maxBuffer: 1024 * 1024,
    windowsHide: true,
    timeout: 12 * 60 * 1000,
  });
  if (completed.error || completed.status !== 0) {
    throw new Error('Feishu device authorization did not complete');
  }
  // v1.0.99 can exit successfully even when only a short-lived token was issued.
  let result;
  try { result = JSON.parse(completed.stdout); } catch { throw new Error('Invalid authorization completion response'); }
  if (result?.event !== 'authorization_complete' || result.refresh_token_issued !== true) {
    throw new Error('Renewable authorization not confirmed. Check refresh settings and published app version.');
  }
  if (!Array.isArray(result.granted) || !readScopes.split(' ').every(scope => result.granted.includes(scope)) ||
      !Array.isArray(result.missing) || result.missing.length) {
    throw new Error('Required Base read scopes were not confirmed');
  }
  console.log('read_scopes_confirmed=true refresh_token_issued=true');
}

try {
  const [mode, first, second] = process.argv.slice(2);
  if (mode === 'seal-session' && first && second) seal(first, second, true);
  else if (mode === 'open-session' && first && second) {
    open(first, second);
    validateSession(second);
    console.log('session_layout_verified=true');
  } else if (mode === 'seal' && first && second) seal(first, second);
  else if (mode === 'open' && first && second) open(first, second);
  else if (mode === 'login' && first) login(first);
  else throw new Error('Usage: auth-state.mjs seal <data-dir> <file> | open <file> <data-dir> | login <lark-cli>');
} catch (error) {
  console.error(error.code ? 'OAuth state filesystem operation failed' : (error.message || 'OAuth state operation failed'));
  process.exitCode = 1;
}
