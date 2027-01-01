# AGENTS.md — mdstudio

Repositori situs statis + Vercel Functions (`arlingkin/mdstudio`). Produksi live: `https://mdstudios.vercel.app` (branch `main`).

## Aturan keras
1. **Jangan pernah push langsung ke `main`** tanpa persetujuan eksplisit pengguna. `main` = produksi live.
2. Alur rilis wajib: branch topik dari `main` → commit kecil & terjelaskan → `bash scripts/check.sh` → push branch → tunggu Vercel preview **success** → jalankan `preview-guard` (bisa lewat `/release-check`) → laporkan Go/No-Go → baru merge setelah pengguna menyetujui.
3. **Jangan mencetak/menyalin secret**: `.env*`, `COOKIE_KEY`, `GOOGLE_CLIENT_SECRET`, `KV_REST_API_TOKEN`, `VERCEL_TOKEN`, `~/.ssh/id_*`. Public key aman, private key tidak.
4. Hanya ubah berkas yang relevan dengan permintaan. Audit eksplorasi bersifat read-only.
5. Verifikasi sebelum commit: `bash scripts/check.sh` harus lulus. Jika mengubah `vercel.json`, `sw.js`, atau `api/`, wajib uji ulang header dan perilaku lewat `scripts/probe.sh` + tes API.
6. Tidak ada `node`/`npm`; gunakan `bun`, `python3`, `curl`, `git`, `rg`. RAM perangkat ~1 GiB — hindari paralelisme kompilasi tinggi.

## Peta kode
- `vercel.json`: header keamanan, cache, rewrite. **Urutan aturan header menang yang terakhir**; aturan `/sw.js` harus tetap paling akhir agar `no-cache` tidak tertimpa catch-all.
- `sw.js`: service worker offline; `V` = versi cache (`mdstudio-vNN`). Naikkan versi bila mengubah aset inti/`CORE`.
- `api/_auth.js`: `origin()` menentukan origin terpercaya dari `APP_ORIGIN` (disarankan) atau host tervalidasi; jangan percaya `x-forwarded-host` mentah.
- `api/_store.js`: klien Upstash Redis REST dengan pipeline + timeout; pakai ini daripada `fetch` langsung.
- `api/_admin.js`: aksi admin di balik `api/notes.js`; daftar akun dibatasi 300 terbaru.
- `api/visit.js`: penghitung kunjungan dengan rate limit per-IP.
- `assets/js/`: UI aplikasi (`app.js`, `ui.js`), Drive (`drive.js`, `driveutil.js`), catatan (`notes*.js`), rendering (`md-render.js`, `preview.js`).

## Workflow "pintar" (checklist cepat)
```bash
bash scripts/check.sh                 # sintaks JS, vercel.json, aset inti SW, tes API
bash scripts/probe.sh https://mdstudios.vercel.app       # smoke + header produksi
bash scripts/probe.sh <preview-url>   # smoke + header preview (butuh bypass bila dilindungi SSO)
```
Bila preview terlindungi Vercel SSO (302 ke `vercel.com/sso-api`), set `VERCEL_AUTOMATION_BYPASS_SECRET` agar `scripts/probe.sh` dapat memeriksa header; tanpa itu, verifikasi memakai `scripts/check.sh` + status deploy GitHub.

## Definisi selesai (DoD) untuk perubahan produksi
- [ ] `bash scripts/check.sh` lulus
- [ ] Preview Vercel success untuk commit terbaru branch topik
- [ ] `preview-guard` melaporkan **GO** (tanpa temuan P0/P1)
- [ ] `main` masih untouched sampai pengguna menyetujui merge
- [ ] Setelah merge: `scripts/probe.sh https://mdstudios.vercel.app` lulus
