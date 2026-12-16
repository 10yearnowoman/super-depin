#!/usr/bin/env bash
# Interactive Linux bootstrap. Never run in Actions, a shared terminal or an agent transcript.
set +x
set -euo pipefail
umask 077
unset LARK_AUTH_STATE_KEY LARK_AUTH_STATE_BLOB
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ -z ${GITHUB_ACTIONS:-} && -z ${CI:-} ]] || fail 'Interactive bootstrap is disabled in CI.'
[[ $# == 1 && ( $1 == --check || $1 == --prepare ) ]] || fail 'Usage: bash bootstrap.sh --check | --prepare'
[[ $(uname -sm) == 'Linux x86_64' ]] || fail 'Requires a private Linux x86_64 session.'
for tool in node curl sha256sum tar mktemp cmp; do
  command -v "$tool" >/dev/null || fail "Missing $tool"
done
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || fail 'Node 22+ required.'
root=$(cd -- "$(dirname -- "$0")" && pwd)
work=$(mktemp -d /tmp/depin-bootstrap.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
trap 'exit 1' HUP INT TERM
cd "$work"
mkdir home bin
# Keep the original desktop browser integration for the authorization helper only.
cli="$work/bin/lark-cli"
url=https://github.com/larksuite/cli/releases/download/v1.0.99/lark-cli-1.0.99-linux-amd64.tar.gz
curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 120 "$url" -o cli.tar.gz
printf '%s  %s\n' fd29f51030dde6919b6ca9173bc87852d3846f253d198022ea2d9ee63527b945 cli.tar.gz | sha256sum --check --status
tar -xzf cli.tar.gz -C bin --no-same-owner
cli=$(find "$work/bin" -type f -name lark-cli -print -quit)
[[ -x $cli ]] || fail 'Missing CLI executable.'
session() {
  export LARKSUITE_CLI_CONFIG_DIR="$work/$1/config" LARKSUITE_CLI_DATA_DIR="$work/$1/data"
}
isolated() {
  env -i PATH="$PATH" HOME="$work/home" LANG=C.UTF-8 \
    LARKSUITE_CLI_CONFIG_DIR="$LARKSUITE_CLI_CONFIG_DIR" LARKSUITE_CLI_DATA_DIR="$LARKSUITE_CLI_DATA_DIR" "$@"
}
session initial
isolated "$cli" --version 2>&1 | grep -E '(^|[^0-9.])1[.]0[.]99([^0-9.]|$)' >/dev/null
isolated "$cli" config init --help > help.txt
for flag in --app-id --app-secret-stdin --brand; do grep -Fq -- "$flag" help.txt; done
echo 'official_cli_verified=true version=1.0.99'
if [[ $1 == --check ]]; then
  if command -v xdg-open >/dev/null || [[ -n ${CODESPACES:-} && -x ${BROWSER:-} ]]; then
    echo 'browser_launcher_found=true (actual handoff untested)'
  else echo 'browser_launcher_found=false'; fi
  exit 0
fi
[[ -t 0 && -t 1 && -t 2 ]] || fail 'Private interactive terminal required.'
command -v xdg-open >/dev/null || [[ ${CODESPACES:-} == true && -x ${BROWSER:-} ]] || fail 'No browser launcher.'
read -rp 'Existing Feishu app only. Type PREPARE to start login: ' confirm
[[ $confirm == PREPARE ]] || fail 'Cancelled.'
read -rsp 'Existing 64-hex state encryption key (hidden): ' key; echo
[[ $key =~ ^[a-fA-F0-9]{64}$ ]] || fail 'Key unavailable or invalid. No rotation attempted.'
read -rsp 'Existing Feishu App ID (hidden): ' app; echo
[[ $app =~ ^cli_[a-zA-Z0-9_-]+$ ]] || fail 'Invalid application ID.'
read -rsp 'App Secret (hidden): ' secret; echo
[[ -n $secret ]] || fail 'Missing app secret.'
printf '%s\n' "$secret" | isolated "$cli" config init --brand feishu --app-id "$app" --app-secret-stdin \
  >/dev/null 2>&1 || fail 'Application setup failed. Check the existing app and its credentials.'
unset secret app
# Do not pass GitHub credentials or the wrapping key to the browser launcher or Feishu CLI.
env -i PATH="$PATH" HOME="$HOME" BROWSER="${BROWSER:-}" CODESPACES="${CODESPACES:-}" \
  DISPLAY="${DISPLAY:-}" VSCODE_IPC_HOOK_CLI="${VSCODE_IPC_HOOK_CLI:-}" \
  LARKSUITE_CLI_CONFIG_DIR="$LARKSUITE_CLI_CONFIG_DIR" LARKSUITE_CLI_DATA_DIR="$LARKSUITE_CLI_DATA_DIR" \
  node "$root/auth-state.mjs" login "$cli"
state() {
  LARK_AUTH_STATE_KEY="$key" node "$root/auth-state.mjs" "$@"
}
state seal-session initial state.enc
state open-session state.enc restored
unset key
cmp -s initial/config/config.json restored/config/config.json || fail 'Config round-trip failed.'
session restored
isolated "$cli" config show >/dev/null 2>&1 || fail 'Restored configuration not recognized.'
node -e '
const fs = require("node:fs");
const encoded = fs.readFileSync("state.enc").toString("base64");
if (encoded.length > 49152) { console.error("Bootstrap exceeds Secret size limit"); process.exit(1); }
fs.writeFileSync("bootstrap.blob",encoded,{flag:"wx",mode:0o600});
console.log("local_roundtrip_verified=true encoded_bytes="+encoded.length);
'
# Save only encrypted output in a fresh private directory outside the checkout.
out=$(mktemp -d /tmp/depin-export.XXXXXXXX)
mv bootstrap.blob "$out/"
printf 'Private encrypted output: %s/bootstrap.blob\nNo GitHub Secrets changed. Remote key match unverified.\n' "$out"
