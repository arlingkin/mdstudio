#!/usr/bin/env bash
# Read-only HTTP/header smoke test for a deployed URL (production or preview).
# Usage: bash scripts/probe.sh https://mdstudios.vercel.app
# For SSO-protected previews: VERCEL_AUTOMATION_BYPASS_SECRET=... bash scripts/probe.sh <url>
set -euo pipefail
BASE="${1:-https://mdstudios.vercel.app}"
BASE="${BASE%/}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

HDR=(-sS -D - -o /dev/null --max-time 20)
if [ -n "${VERCEL_AUTOMATION_BYPASS_SECRET:-}" ]; then
  HDR+=(-H "x-vercel-protection-bypass: $VERCEL_AUTOMATION_BYPASS_SECRET")
fi

for spec in "root:/" "sw:/sw.js" "visit:/api/visit" "appjs:/assets/js/app.js"; do
  name="${spec%%:*}"
  path="${spec#*:}"
  curl "${HDR[@]}" "$BASE$path" >"$TMP/$name"
done

python3 - "$TMP" "$BASE" <<'PY'
import os, sys, re
tmp, base = sys.argv[1], sys.argv[2]
def parse(name):
    raw = open(os.path.join(tmp, name), encoding='utf-8', errors='ignore').read()
    lines = [l.strip() for l in raw.replace('\r', '').splitlines() if l.strip()]
    status = 0
    hdrs = {}
    for l in lines:
        m = re.match(r'^HTTP/\S+\s+(\d{3})', l)
        if m: status = int(m.group(1))
        elif ':' in l:
            k, v = l.split(':', 1); hdrs[k.strip().lower()] = v.strip()
    return status, hdrs, lines

s, h, lines = parse('root')
if s == 302 and any('vercel.com/sso-api' in l for l in lines):
    print('BLOCKED: preview is protected by Vercel SSO.')
    print('Set VERCEL_AUTOMATION_BYPASS_SECRET=<secret> and rerun, or open the preview URL in a browser.')
    sys.exit(2)
errs = []
def check(cond, msg):
    print(('PASS  ' if cond else 'FAIL  ') + msg)
    if not cond: errs.append(msg)

check(s == 200, f'GET / -> 200 (got {s})')
check('strict-transport-security' in h, 'HSTS header on /')
csp = h.get('content-security-policy', '')
check("frame-ancestors 'none'" in csp and "object-src 'none'" in csp, 'CSP frame-ancestors/object-src on /')
check(h.get('x-content-type-options') == 'nosniff', 'nosniff on /')

s, h, _ = parse('sw')
check(s == 200, f'GET /sw.js -> 200 (got {s})')
check('no-cache' in h.get('cache-control', '').lower(), f'/sw.js Cache-Control no-cache (got {h.get("cache-control")})')

s, h, _ = parse('visit')
check(s in (200, 400, 405), f'GET /api/visit -> expected 200/400/405 (got {s})')
check('no-store' in h.get('cache-control', '').lower(), f'/api/ Cache-Control no-store (got {h.get("cache-control")})')

s, _, _ = parse('appjs')
check(s == 200, f'GET /assets/js/app.js -> 200 (got {s})')

if errs:
    print(f'{len(errs)} FAILED on {base}')
    sys.exit(1)
print(f'ALL PROBE CHECKS PASSED on {base}')
PY
