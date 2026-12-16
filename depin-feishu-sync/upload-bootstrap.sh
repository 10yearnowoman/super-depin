#!/usr/bin/env bash
# Explicit, interactive import of a new BLOB only. Never set or read the repository key.
set +x
set -euo pipefail
umask 077
[[ -z ${CI:-} && -z ${GITHUB_ACTIONS:-} && -t 0 && -t 1 && -t 2 ]] || exit 1
[[ $# == 1 && $1 =~ ^/tmp/depin-export\.[a-zA-Z0-9]{8}/bootstrap\.blob$ ]] || exit 1
blob=$1
[[ -f $blob && ! -L $blob && -O $blob && ! -L ${blob%/*} && -O ${blob%/*} ]] || exit 1
[[ $(stat -c %a "$blob") == 600 && $(stat -c %a "${blob%/*}") == 700 ]] || exit 1
[[ -s $blob && $(stat -c %s "$blob") -le 49152 ]] || exit 1
repo=github.com/10yearnowoman/super-depin
unset GH_DEBUG DEBUG
export GH_PROMPT_DISABLED=1
names=$(gh api --hostname github.com --paginate repos/10yearnowoman/super-depin/actions/secrets --jq '.secrets[].name') || exit 1
grep -qx LARK_AUTH_STATE_KEY_V2 <<<"$names" || { echo 'Missing repository key.'; exit 1; }
if grep -qxE 'LARK_AUTH_STATE_BLOB(_V2)?' <<<"$names"; then
  echo 'BLOB already exists. Stop and review rotation separately.'
  exit 1
fi
read -rp "Type UPLOAD to set only LARK_AUTH_STATE_BLOB_V2 on $repo: " confirm
[[ $confirm == UPLOAD ]] || exit 1
gh secret set LARK_AUTH_STATE_BLOB_V2 --repo "$repo" < "$blob" >/dev/null 2>&1 || { echo 'Secret upload failed. Confirm repository access.'; exit 1; }
echo 'Uploaded. Run check_pair only before any probe. Remove the private output after verification.'
