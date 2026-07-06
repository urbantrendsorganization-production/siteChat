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
**http://localhost:3001/**.

## Serving the dashboard at sitechat.urbantrends.dev

The dashboard is a **standalone Next zone** served at the **root** of its own
subdomain (empty `basePath`). The host Caddy fronts the subdomain and proxies
everything that isn't `/api/*` or a WebSocket to the dashboard; the API and WSS
relay live under `/api/*` and the upgrade header. See `Caddyfile.example`.

1. **Deploy the dashboard** (the `dashboard` compose service, image built by
   CI), built with:
   - `NEXT_PUBLIC_BASE_PATH=` (empty — root serving)
   - `NEXT_PUBLIC_API_URL=https://sitechat.urbantrends.dev` (REST + WebSocket
     target; baked at build time by CI)
2. **Front it with Caddy.** Import the `sitechat.urbantrends.dev` block from
   `Caddyfile.example` into the host Caddy (`/etc/caddy/conf.d/sitechat.caddy`).
   The dashboard's API/WS calls go straight to the relay on the same origin.
3. **Relay config for production** (`api/`, `DJANGO_DEBUG=false`): set
   `DJANGO_ALLOWED_HOSTS=sitechat.urbantrends.dev` so the host check passes, and
   `CORS_ALLOWED_ORIGINS`/`WS_STAFF_ALLOWED_ORIGINS=https://sitechat.urbantrends.dev`
   so the staff dashboard's REST and WebSocket origin checks pass. `.env.prod.example`
   ships these already.

## Crypto

All cryptography is libsodium-only, exactly per the **Crypto Spec** in
`CLAUDE.md`: X25519 sealed boxes both directions, Argon2id (`crypto_pwhash`,
MODERATE) to derive the admin/recovery wrapping keys and auth verifiers, and
`crypto_secretbox` to wrap the dual-stored team secret key. The SDK uses
`libsodium-wrappers`; the dashboard uses `libsodium-wrappers-sumo` (the only
build that ships `crypto_pwhash`). The recovery passphrase is a BIP39 mnemonic
whose entropy comes from libsodium.
