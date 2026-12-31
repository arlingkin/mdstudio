# HANDOFF

## Progress
- 24b4a34: public notes (/notes, /:slug), email sign-in, admin moderation, sw v34. Deploy status: success.
- Owner reports the Vercel/Google setup as finished.

## Decisions
- Account id = HMAC(email) with NOTES_ID_SECRET, else COOKIE_KEY (owner uses COOKIE_KEY: do not rotate it).
- A creator slot is taken at first sign-in. Note pages are never cached.
- New root page/folder: add to RESERVED (api/_notes.js) and the no-store pattern (vercel.json).

## TODO
- Confirm on the live site: Google sign-in (notes and Drive), /<slug> page, delete then reload.
