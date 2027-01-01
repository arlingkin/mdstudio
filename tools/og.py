"""Renders the 1200x630 share cards in assets/og/ for the static pages.
Run from the repo root: python3 tools/og.py  (needs Playwright, DM Sans, DM Mono or a mono fallback).
After changing a card, give it a new file name: chat apps cache previews by URL."""
import base64, pathlib
from playwright.sync_api import sync_playwright

LOGO = 'data:image/svg+xml;base64,' + base64.b64encode(pathlib.Path('assets/icons/logo.svg').read_bytes()).decode()
# name: (accent, title, description, panel label, rows of (heading, detail))
CARDS = {
  'guide': ('#d9ff59', 'Guide', 'Set up in five minutes on desktop, mobile or web.', 'Contents', [
    ('Your first 5 minutes', ''), ('Google Drive', 'sync your files'), ('GitHub', 'edit and push repos'), ('Install & offline', 'use it like an app'), ('Shortcuts', 'work faster')]),
  'privacy': ('#8ee8ff', 'Privacy', 'What stays on your device, and what leaves it.', 'Where your data goes', [
    ('Device files', 'stay in your browser'), ('Google Drive', 'only when you connect'), ('GitHub', 'only when you connect'), ('Public notes', 'anyone can read them'), ('Ads and analytics', 'none')]),
  'terms': ('#ae8cff', 'Terms', 'The rules for using mdstudio, in plain sections.', 'Terms of Service', [
    ('The service', ''), ('Your account and files', ''), ('Acceptable use', ''), ('No warranty', ''), ('Public notes', '')]),
  'notes': ('#ff8a5c', 'Notes', 'Publish Markdown as a page with its own short link.', 'Your note, online', [
    ('mdstudios.vercel.app/my-note', ''), ('Write', 'plain Markdown'), ('Publish', 'indexed or no-index'), ('Share', 'one short link'), ('Edit or delete', 'any time')]),
  'drive': ('#78a6ff', 'Drive', 'Browse, preview and transfer your Google Drive files.', 'My Drive', [
    ('Projects', 'folder'), ('Photos', 'folder'), ('README.md', 'Markdown'), ('report.pdf', 'PDF'), ('backup.zip', 'archive')]),
}
PAGE = '''<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;font-family:"DM Sans",sans-serif;color:#f7f8ff;background:
 radial-gradient(circle at 10%% 0,%(a)s2e,transparent 45%%),
 linear-gradient(#d8e0ff0a 1px,transparent 1px) 0 0/40px 40px,linear-gradient(90deg,#d8e0ff0a 1px,transparent 1px) 0 0/40px 40px,#0a1020}
.mono{font-family:"DM Mono","DejaVu Sans Mono",monospace}
.l{position:absolute;left:72px;top:64px;bottom:64px;width:520px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:18px;font-size:34px;font-weight:700}
.brand img{width:68px;height:68px}
h1{margin-top:auto;font-size:128px;line-height:1;letter-spacing:-3px;color:%(a)s}
p{margin-top:26px;font-size:34px;line-height:1.35;color:#c3c9da}
.win{position:absolute;right:64px;top:80px;width:500px;height:470px;border:1px solid #d8e0ff33;border-radius:18px;background:#111a33;box-shadow:0 30px 60px #0008;overflow:hidden}
.top{display:flex;gap:10px;align-items:center;padding:0 24px;height:62px;border-bottom:1px solid #d8e0ff22;font-size:19px;color:%(a)s}
.top i{width:12px;height:12px;border-radius:50%%;background:#d8e0ff40}
.top span{margin-left:10px}
.row{display:flex;justify-content:space-between;align-items:center;gap:16px;height:80px;margin:0 24px;border-bottom:1px solid #d8e0ff1a;font-size:23px;font-weight:600;white-space:nowrap}
.row:last-child{border:0}
.row small{font-size:18px;font-weight:400;color:#a8b0c5}
.row b{width:8px;height:28px;border-radius:4px;background:%(a)s;margin-right:-2px}
.row div{display:flex;align-items:center;gap:16px}
</style><div class="l"><div class="brand"><img src="%(logo)s">mdstudio</div><h1>%(title)s</h1><p>%(desc)s</p></div>
<div class="win"><div class="top mono"><i></i><i></i><i></i><span>%(label)s</span></div>%(rows)s</div>'''

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={'width': 1200, 'height': 630})
    for name, (a, title, desc, label, rows) in CARDS.items():
        html = ''.join(f'<div class="row"><div><b></b>{h}</div><small class="mono">{d}</small></div>' for h, d in rows)
        page.set_content(PAGE % dict(a=a, logo=LOGO, title=title, desc=desc, label=label, rows=html))
        page.evaluate('document.fonts.ready')
        page.screenshot(path=f'assets/og/og-{name}.png')
    browser.close()
