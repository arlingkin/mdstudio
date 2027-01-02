#!/usr/bin/env bash
# Fast offline gate before commit: syntax, config invariants, SW precache paths, mocked API tests.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v node >/dev/null || { echo "FAIL: node is required"; exit 1; }
command -v python3 >/dev/null || { echo "FAIL: python3 is required"; exit 1; }

echo "== 1/5 JS syntax =="
count=0
while IFS= read -r f; do
  node --check "$f" || { echo "FAIL: syntax $f"; exit 1; }
  count=$((count + 1))
done < <(find api assets/js sw.js tests tools -name '*.js' -o -name '*.cjs' | sort)
echo "PASS  $count JS files parse"

echo "== 2/5 vercel.json invariants =="
python3 - <<'PY'
import json, re, sys
d = json.load(open('vercel.json'))
rules = d['headers']
def matches(src, url):
    # vercel.json sources are regex-style path patterns; Vercel applies them anchored.
    return re.match('^' + src + '$', url)
def header(url, key):
    val = None
    for r in rules:
        if matches(r['source'], url):
            for h in r['headers']:
                if h['key'].lower() == key.lower():
                    val = h['value']  # last matching rule wins on Vercel
    return val
assert header('/sw.js', 'Cache-Control') == 'no-cache', 'sw.js must end with no-cache'
assert header('/api/visit', 'Cache-Control') == 'no-store', 'api must be no-store'
assert header('/', 'Content-Security-Policy'), 'missing global CSP'
assert "frame-ancestors 'none'" in header('/', 'Content-Security-Policy')
assert 'nosniff' == header('/', 'X-Content-Type-Options')
print('PASS  header precedence, CSP, nosniff')
PY

echo "== 3/5 service worker precache paths =="
python3 - <<'PY'
import os, re, sys
s = open('sw.js').read()
m = re.search(r'const CORE = \[(.*?)\];', s, re.S)
assert m, 'CORE list not found'
urls = re.findall(r"'([^']+)'", m.group(1))
assert urls, 'CORE list empty'
def target(u):
    if u == '/': return 'index.html'
    p = u.lstrip('/')
    return p if os.path.isfile(p) else p + '.html'
for u in urls:
    p = target(u)
    assert os.path.isfile(p), f'missing precache target: {u} -> {p}'
print(f'PASS  {len(urls)} core precache targets exist')
PY

echo "== 4/5 mocked API tests =="
node tests/api.test.cjs
node tests/github-auth.test.cjs

echo "== 5/5 whitespace =="
git diff --check
echo "PASS  no whitespace errors"
echo "ALL CHECKS PASSED"
