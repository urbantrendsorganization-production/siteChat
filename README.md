# SiteChat

An embeddable, **end-to-end encrypted** chat plugin for websites and apps —
a tool by [UrbanTrends](https://urbantrends.dev).

The server is a dumb, untrusted relay: it stores and routes **ciphertext only**
and never sees plaintext or unwrapped keys. See [`CLAUDE.md`](./CLAUDE.md) for
the full product brief, the binding **Crypto Spec**, and the **MVP build scope**.

## Monorepo layout

| Path         | What                                                                 |
|--------------|----------------------------------------------------------------------|
| `sdk/`       | `@urbantrends/sitechat` — embeddable widget (TS + React + libsodium) |
| `api/`       | Django + DRF + Channels (ASGI) relay, Celery worker, PyNaCl          |
| `dashboard/` | Next.js + shadcn staff inbox (client-side decryption)                |

## Quick start

```bash
make up        # build + start postgres, redis, api (ASGI), worker
make migrate   # apply migrations
make test      # run the api test suite
make down      # stop everything
```

Once up, the API health probe should return **200**:

```bash
curl http://localhost:8000/api/health/
```

The `dashboard` compose service builds the staff inbox and serves it on
**http://localhost:3001/tools/sitechat**.

## Serving the dashboard at urbantrends.dev/tools/sitechat

The dashboard is a **standalone Next zone** built with
`basePath=/tools/sitechat`, so it owns that whole path (pages and `_next`
assets). The main site forwards to it — no code lives in the website for the
tool itself.

1. **Deploy the dashboard** (its own Vercel project or the `dashboard` compose
   service), built with:
   - `NEXT_PUBLIC_BASE_PATH=/tools/sitechat`
   - `NEXT_PUBLIC_API_URL=https://<relay-origin>` (REST + WebSocket target)
2. **Point the site at it.** In the website frontend (`ut-frontend`) set
   `SITECHAT_DASHBOARD_URL` to the dashboard's URL. Its `next.config.ts` then
   rewrites `/tools/sitechat/*` to the zone (already wired). Works the same on
   Vercel and self-host — the dashboard's API/WS calls go straight to the relay,
   not through the site.
3. **Relay config for production** (`api/`, `DJANGO_DEBUG=false`): set
   `CORS_ALLOWED_ORIGINS=https://urbantrends.dev` and add the dashboard origin
   to `DJANGO_ALLOWED_HOSTS` so the WebSocket origin check passes.

## Crypto

All cryptography is libsodium-only, exactly per the **Crypto Spec** in
`CLAUDE.md`: X25519 sealed boxes both directions, Argon2id (`crypto_pwhash`,
MODERATE) to derive the admin/recovery wrapping keys and auth verifiers, and
`crypto_secretbox` to wrap the dual-stored team secret key. The SDK uses
`libsodium-wrappers`; the dashboard uses `libsodium-wrappers-sumo` (the only
build that ships `crypto_pwhash`). The recovery passphrase is a BIP39 mnemonic
whose entropy comes from libsodium.
