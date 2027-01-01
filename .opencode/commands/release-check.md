---
description: Gate pra-merge — jalankan check lokal lalu subagent preview-guard untuk produksi
---
Jalankan workflow rilis aman untuk branch saat ini di `$HOME/mdstudio` (jangan pernah merge atau push ke `main` tanpa persetujuan saya):

1. `cd "$HOME/mdstudio" && bash scripts/check.sh`
2. Periksa status deploy Vercel untuk HEAD dan, bila perlu, `bash scripts/probe.sh https://mdstudios.vercel.app`.
3. Luncurkan subagent `preview-guard` (read-only) untuk meninjau `git diff origin/main..HEAD`, header/cache, service worker, keamanan API, dan kesiapan produksi.
4. Laporkan keputusan GO/NO-GO beserta temuan P0/P1 dan URL preview. Tunggu konfirmasi saya sebelum merge ke `main`.
