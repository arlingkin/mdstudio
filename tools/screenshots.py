"""Builds the README screenshots in assets/img/readme/ from the real pages with dummy data.
Run from the repo root: python3 tools/screenshots.py  (needs Playwright and Pillow). No network: APIs are mocked."""
import base64, io, json, mimetypes, os
from playwright.sync_api import sync_playwright
from PIL import Image

BASE, OUT = 'http://mdstudio.test', 'assets/img/readme'
DOC = """# Weekend trip plan

A short checklist for **Bromo**, shared with the team.

- [x] Book the homestay
- [x] Rent a jeep
- [ ] Pack warm jackets

| Day | Plan | Budget |
| --- | --- | ---: |
| Sat | Drive and check in | 40 |
| Sun | Sunrise viewpoint | 25 |

```js
const total = [40, 25].reduce((a, b) => a + b);
```

> Leave at 03:00 to catch the sunrise.
"""
FOLDER = 'application/vnd.google-apps.folder'
def item(i, name, mime, size=0):
    f = dict(id=str(i), name=name, mimeType=mime, modifiedTime=f'2026-12-{28 - i:02d}T09:00:00Z', parents=['root'],
             ownedByMe=True, capabilities=dict(canEdit=True, canTrash=True, canRename=True))
    if size: f['size'] = str(size)
    return f
DRIVE = [item(1, 'Projects', FOLDER), item(2, 'Travel photos', FOLDER), item(3, 'Invoices', FOLDER),
         item(4, 'trip-plan.md', 'text/markdown', 2400), item(5, 'meeting-notes.md', 'text/markdown', 5100),
         item(6, 'budget-2027.csv', 'text/csv', 18000), item(7, 'brochure.pdf', 'application/pdf', 840000), item(8, 'assets.zip', 'application/zip', 5300000)]
NOTES = [dict(slug=s, title=t, bytes=b, updated=1798600000000 - i * 86400000, taken=0, reason='', hidden=h) for i, (s, t, b, h) in enumerate([
    ('trip-plan', 'Weekend trip plan', 2400, False), ('release-notes', 'Release notes 2.0', 3900, False), ('recipe-sambal', 'Sambal recipe', 1200, True)])]

def handle(route):
    url = route.request.url
    if 'googleapis.com' in url:
        if '/about' in url: return route.fulfill(json={'storageQuota': {'limit': '16106127360', 'usage': '3221225472'}, 'user': {'displayName': 'Demo User', 'emailAddress': 'demo@example.com'}})
        return route.fulfill(json={'files': DRIVE if 'in+parents' in url or 'in%20parents' in url else []})
    if not url.startswith(BASE): return route.abort()
    path = url[len(BASE):].split('?')[0]
    if path == '/api/auth/token': return route.fulfill(json={'access_token': 'demo', 'expires_in': 3600})
    if path == '/api/notes':
        action = json.loads(route.request.post_data)['action']
        return route.fulfill(json={'notes': NOTES, 'max': 20, 'admin': False, 'blocked': False, 'email': 'demo@example.com'} if action == 'list' else {'email': 'demo@example.com'})
    file = '.' + {'/': '/index.html', '/drive': '/drive.html', '/notes': '/notes.html'}.get(path, path)
    if os.path.isfile(file): return route.fulfill(path=file, content_type=mimetypes.guess_type(file)[0] or 'text/plain')
    route.fulfill(status=404)

def frame(browser, shots, name):
    """Puts one or more raw shots in window frames on the brand background and saves a WebP."""
    wins = ''.join(f'<figure style="width:{w}px"><div><i></i><i></i><i></i></div><img src="data:image/png;base64,{base64.b64encode(s).decode()}"></figure>' for s, w in shots)
    page = browser.new_page(viewport={'width': 1440, 'height': 400})
    page.set_content('<!doctype html><style>body{margin:0;display:flex;gap:48px;justify-content:center;align-items:center;padding:56px;background:radial-gradient(circle at 0 0,#d9ff5930,transparent 45%),radial-gradient(circle at 100% 100%,#78a6ff38,transparent 50%),#0a1020}'
                     'figure{margin:0;border:1px solid #d8e0ff33;border-radius:14px;overflow:hidden;box-shadow:0 30px 60px #0009;background:#111a33}figure div{display:flex;gap:8px;padding:12px 14px}'
                     'i{width:11px;height:11px;border-radius:50%;background:#d8e0ff45}img{display:block;width:100%}</style>' + wins)
    page.wait_for_function('[...document.images].every(i => i.complete)')
    Image.open(io.BytesIO(page.screenshot(full_page=True))).save(f'{OUT}/{name}.webp', quality=90)
    page.close()

def shot(browser, path, width, height, ready, setup=None):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2, locale='en-US', service_workers='block', is_mobile=width < 500, has_touch=width < 500)
    ctx.add_init_script("try{localStorage.setItem('mdstudio-lang','en');localStorage.setItem('lang','en')}catch(e){}")
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/*', handle)
    page.goto(BASE + path)
    page.wait_for_selector(ready, timeout=10000)
    if setup: setup(page)
    page.wait_for_timeout(1500)
    if errors: print(path, errors)
    png = page.screenshot()
    ctx.close()
    return png

SEED = """doc => new Promise(done => { const r = indexedDB.open('mdstudio', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('files', { keyPath: 'path' }); r.result.createObjectStore('meta'); };
  r.onsuccess = () => { const x = r.result.transaction(['files', 'meta'], 'readwrite');
    x.objectStore('meta').put({ tabs: ['trip-plan.md'], active: 'trip-plan.md' }, 'ui');
    [['trip-plan.md', doc], ['notes/meeting.md', '# Meeting notes'], ['notes/ideas.md', '# Ideas']].forEach(([path, content]) =>
      x.objectStore('files').put({ path, content, src: { type: 'local' }, dirty: false, updated: Date.now() }));
    x.oncomplete = () => { r.result.close(); done(); }; }; })"""
def write(page):
    page.evaluate(SEED, DOC)
    page.reload()
    page.wait_for_function("document.getElementById('ta').value.length > 0")
with sync_playwright() as pw:
    b = pw.chromium.launch()
    frame(b, [(shot(b, '/', 1280, 760, '#app, body', write), 1280)], 'editor')
    frame(b, [(shot(b, '/drive', 1280, 860, 'text=trip-plan.md'), 1280)], 'drive')
    frame(b, [(shot(b, '/', 390, 800, '#app, body', write), 390), (shot(b, '/drive', 390, 800, 'text=trip-plan.md'), 390), (shot(b, '/notes', 390, 800, 'text=Release notes 2.0', lambda p: p.evaluate("document.getElementById('list').scrollIntoView()")), 390)], 'mobile')
    b.close()
