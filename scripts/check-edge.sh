#!/usr/bin/env bash
# Targets an isolated, migrated QA replica set. The test creates temporary keys.
set -euo pipefail
cd "$(dirname "$0")/../apps/api"
: "${TEST_TLS_URL:?HTTPS origin}" "${TEST_TLS_CA:?test CA file}" "${TEST_REPLICA_URLS:?comma-separated direct replicas}"
: "${TEST_DATABASE_URL:?disposable test database}" "${TEST_PQ_PUBLIC_KEY:?pinned public key}"
: "${TEST_REDIRECT_URL:?HTTP edge}" "${TEST_HTTP_URL:?direct HTTP API origin}"
export DATABASE_URL="$TEST_DATABASE_URL" NODE_EXTRA_CA_CERTS="$TEST_TLS_CA" TEST_PQ_URL="$TEST_TLS_URL"
address=${TEST_TLS_URL#https://}
[[ "$TEST_TLS_URL" = "https://$address" && "$address" != */* ]]
host=${address%%:*}
if [[ "$address" == "$host" ]]; then address="$host:443"; fi
identity=(-verify_hostname "$host")
if [[ "$host" =~ ^[0-9.]+$ ]]; then identity=(-verify_ip "$host"); fi
probe() {
  openssl s_client -connect "$address" -servername "$host" -brief -CAfile "$TEST_TLS_CA" \
    -verify_return_error "${identity[@]}" "$@" </dev/null 2>&1
}
result=$(probe -tls1_3 -groups X25519MLKEM768)
grep -Fq 'TLSv1.3' <<<"$result"
grep -Fq 'X25519MLKEM768' <<<"$result"
printf '%s\n' "$result"
if probe -tls1_2 >/dev/null || probe -tls1_3 -groups X25519 >/dev/null; then
  echo 'The strict PQ edge accepted a disallowed TLS profile' >&2
  exit 1
fi
for test in proxy-cluster post-quantum-roundtrip; do
  bun test --timeout 65000 "test/integration/$test.test.ts"
done
