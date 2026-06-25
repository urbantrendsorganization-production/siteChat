We're building SiteChat. The full spec is in CLAUDE.md at the repo root —
read it completely before writing any code. The "Crypto Spec (decided)" and
"MVP Build Scope (B2C only)" sections are binding contracts, not suggestions.

## Your first task: scaffold only. Do not implement features yet.

Set up the monorepo with three workspaces and a working Docker Compose:
- sdk/        → @urbantrends/sitechat — TypeScript + React + shadcn/ui, libsodium-wrappers
- api/        → Django + DRF + Channels (ASGI), Celery, PyNaCl (server never en/decrypts content)
- dashboard/  → Next.js + shadcn/ui

docker-compose.yml services: api (ASGI/Daphne or Uvicorn), worker (Celery),
redis, postgres. Caddy config can be a stub for now. Add a Makefile or
justfile with `up`, `down`, `migrate`, `test`.

Stop after scaffolding and show me:
1. The directory tree.
2. docker-compose.yml.
3. Confirmation that `docker compose up` brings the stack up clean and
   `/api/health/` returns 200.

## Hard rules for the whole project
- Implement the Crypto Spec EXACTLY. libsodium only — no other primitives,
  no hand-rolled crypto. Sealed boxes both directions, X25519 keys,
  Argon2id (MODERATE) to derive the team-key wrapping key, crypto_secretbox
  to wrap it. If anything in the Crypto Spec is ambiguous or seems wrong,
  STOP and ask me — never substitute your own scheme.
- The server is a dumb relay. It stores and routes ciphertext only. There
  must be NO plaintext message column anywhere in the data model.
- Stay strictly inside the MVP Build Scope. Do not scaffold or stub B2B,
  C2C, B2AI, attachments, search, or per-staff key wrapping.
- Match the existing UrbanTrends conventions (Docker Compose, GitHub Actions,
  Caddy on Hetzner). Use the code-reviewer subagent before declaring any
  milestone done.

After scaffolding is approved, the next milestone is a single E2EE round-trip:
visitor encrypts → server stores ciphertext → staff unlocks team key with
admin code → decrypts → replies → visitor decrypts. We'll do that as the
second task.

## The Full scope

# SiteChat — Product Brief

**An embeddable, encrypted chat plugin for websites and apps.**
A product by [UrbanTrends](https://urbantrends.dev)

---

## Overview

SiteChat is a third-party chat tool that drops secure, real-time messaging into any website or app. It enables end-to-end encrypted conversations between any two or more parties — client ↔ staff, staff ↔ staff, or client ↔ AI — without the business having to build a messaging stack of its own.

The goal is simple: **production-ready chat in minutes, not weeks.**

---

## The Problem

Most websites give visitors no good way to talk to the business before they commit. This creates friction at the exact moment it matters most.

- **Pre-purchase uncertainty.** Before a client places an order or decides to buy, they often have questions and no clear, low-effort channel to ask them.
- **Scattered communication.** Inquiries arrive across email, social DMs, and contact forms, with no single place for staff to see and respond to them.
- **Slow, fragmented responses.** Admins and management lack a unified view of what clients actually need, so replies are delayed and context is lost.

SiteChat solves this by routing every conversation into one unified dashboard, so the business is notified the moment a client reaches out — and can respond instantly while the rest of the site keeps doing its job.

---

## Who It's For

| Mode | Description | Status |
|------|-------------|--------|
| **B2C** | Business ↔ customer chat (the core use case) | Primary |
| **B2B** | Business ↔ business, with full integration on both ends | Supported when both parties integrate |
| **B2AI** | Customer chat handled or assisted by an AI agent | Supported |
| **C2C** | Customer ↔ customer (e.g. within reviews / community) | In review / roadmap |

---

## How It Works

### Architecture & Build

- **Real-time delivery.** Communication is powered by WebSockets for low-latency, high-quality real-time messaging.
- **End-to-end encrypted.** Messages are encrypted on the sender's device and only decrypted by the intended recipients. The server relays ciphertext and never sees plaintext, so conversations stay private even from UrbanTrends.
- **Frontend.** Built with shadcn/ui for a clean, modern interface, paired with custom illustrations to make the experience feel polished and on-brand.
- **Distributed as an SDK / package.** SiteChat ships as a drop-in SDK so it can be embedded anywhere in a website or app with minimal setup.

### Admin Dashboard

- The admin dashboard lives at **`urbantrends.dev/tools/sitechat/`**.
- The business enters its **unique admin code** and the dashboard loads immediately — no lengthy onboarding.
- From there, staff see every incoming conversation in one unified inbox, get notified of new client messages, and respond directly.

---

## Integration Flow

1. Sign up and receive a unique admin code.
2. Install the SiteChat SDK / package into your site or app.
3. Drop in the chat component wherever you want communication to live.
4. Open `urbantrends.dev/tools/sitechat/`, enter your admin code, and start responding.

---

## Why It Matters

The whole point of SiteChat is to **streamline chat integration with no headaches** — getting businesses up and running in minutes while delivering a high-quality chatting experience from the first message. It turns a hard, easy-to-get-wrong piece of infrastructure into a single integration step.

---

## Design Decisions

### Encryption: end-to-end, in real time

SiteChat uses **end-to-end encryption (E2EE)**. Each participant holds their own keypair; messages are encrypted on-device to the recipients' public keys, and the server only relays ciphertext. Plaintext never touches UrbanTrends' infrastructure.

This has one important consequence worth designing around up front: **the server can't read messages, so the admin dashboard must decrypt client-side.** That shapes a few things:

- The **unique admin code** can't just be a lookup token — it (or a passphrase tied to it) must unlock the staff-side private key in the browser so the dashboard can decrypt conversations after fetching them.
- For a support inbox where multiple staff may handle the same client, conversations are encrypted to a **shared staff/team key** (or per-conversation keys wrapped to each staff member's public key), so any authorized staff member can read and reply — without weakening E2EE.
- **Key recovery matters.** If a staff key is lost, those conversations become unrecoverable. We'll need a recovery mechanism (e.g. an encrypted key backup unlocked by the admin) so a forgotten code doesn't mean lost history.
- Server-side features that need message content — search, AI replies, analytics — can only run **client-side** or with the user's explicit opt-in to share a decrypted copy. This is a deliberate tradeoff: privacy first.

### Pricing: free at launch

SiteChat launches **free for everyone** — no tiers, no seat limits, no paywalled core features. The priority is adoption: get the SDK into as many sites as possible and prove the integration-in-minutes promise.

Monetization is intentionally deferred. Once there's real usage, likely paid directions include managed/hosted relay at scale, message history retention beyond a baseline, advanced AI assist, team analytics, and white-label/branding removal — but none of that gates the core chat experience at launch.

### B2AI: AI as an explicit participant

Because messages are E2EE, an AI agent can only take part if it's a **real participant in the conversation** with its own keypair — the client encrypts to the AI's key, and decryption happens in the trusted environment where the agent runs. A passive server-side bot reading everyone's messages would break E2EE, so that's off the table by design.

Launch scope is **assist / human-in-the-loop**: the AI drafts suggested replies for staff to review and send, and can auto-respond to common questions only when a business explicitly enables it for a given conversation. Fully autonomous AI handling is a later, opt-in step.

### History & persistence

Conversation history is **retained by default** so clients and staff can pick up where they left off, stored as ciphertext the server can't read. Each business can configure a retention window, and a baseline free-tier retention period applies. Because storage is encrypted, deletion is a true purge of the ciphertext — there's no readable copy left behind.

### C2C moderation

C2C (customer-to-customer, e.g. within reviews) stays on the roadmap rather than the launch. The blocker isn't technical — it's safety: peer-to-peer chat needs spam, abuse, and harassment controls, plus a reporting flow. Notably, E2EE makes server-side content moderation impossible, so any C2C launch will rely on **client-side reporting** (a user surfaces a message, which decrypts it for review only with their action) plus rate limiting and blocking. We'll design this properly before shipping it.

---

## Tech Stack

SiteChat is built on the existing UrbanTrends stack, so it reuses infrastructure and tooling already in production.

| Layer | Technology | Role |
|-------|-----------|------|
| **Backend** | Django + Django REST Framework | Account/admin-code management, REST API, business config |
| **Realtime** | Django Channels + Redis (channel layer) | WebSocket connections, message relay, presence |
| **Async jobs** | Celery + Redis | Notifications, webhooks, retention/purge jobs, AI-assist tasks |
| **Database** | PostgreSQL | Encrypted message storage, metadata, key material (public keys, wrapped keys) |
| **Cache / pub-sub** | Redis | Channel layer backplane, presence, rate limiting, token cache |
| **Widget SDK** | TypeScript + React + shadcn/ui | The embeddable chat component clients drop into their site |
| **Encryption (client)** | `libsodium-wrappers` (WASM) | Key generation, encryption/decryption, key wrapping — all in-browser. No Web Crypto, no other primitives. |
| **Admin dashboard** | Next.js + shadcn/ui | Staff inbox at `urbantrends.dev/tools/sitechat/`, client-side decryption |
| **Mobile (later)** | Flutter SDK | Native embedding for mobile apps |
| **Packaging** | npm package (`@urbantrends/sitechat`) | Versioned, semver-released SDK distribution |
| **Infra** | Docker Compose on Hetzner, Caddy reverse proxy | Hosting for the relay, API, and dashboard |
| **CI/CD** | GitHub Actions | Build, test, publish SDK, deploy services |

A guiding principle: the **server stays a dumb, untrusted relay**. All cryptography happens on the client. The backend's job is routing ciphertext, persisting it, managing presence, and handling everything that doesn't require reading message content.

---

## System Architecture

At a high level there are four moving parts:

1. **The Widget SDK** — embedded in the client's website/app. Generates and holds the visitor's keypair, encrypts outgoing messages, decrypts incoming ones, and opens a WebSocket to the relay.
2. **The Relay (Django Channels + Redis)** — accepts WebSocket connections, authenticates them, and forwards encrypted payloads to the right recipients. It never decrypts anything.
3. **The API (Django + DRF)** — handles signup, admin-code issuance, public-key directory, conversation metadata, and configuration. Stateless request/response over HTTPS.
4. **The Admin Dashboard (Next.js)** — staff inbox served from `urbantrends.dev/tools/sitechat/`. Unlocks the staff key from the admin code, fetches ciphertext, and decrypts it in the browser.

### Message flow (client → staff)

1. A visitor opens the widget. The SDK generates a keypair (or restores it from local storage) and registers the **public key** with the API.
2. The visitor types a message. The SDK encrypts it to the recipient key(s) — for support, the **shared staff/team public key** — using the client's crypto library.
3. The ciphertext is sent over the WebSocket to the relay, which persists it to PostgreSQL and forwards it to any connected staff sessions for that business.
4. Celery fires off-channel notifications (email/push) if no staff session is live.
5. A staff member opens the dashboard, unlocks the team private key with their admin code, pulls the ciphertext, and decrypts it locally to read and reply.

Throughout, the server only ever holds and moves **ciphertext plus routing metadata** (who, when, which conversation) — never message content.

---

## Data Model (initial sketch)

- **Business** — the integrating company; owns an admin code, team keypair (public stored server-side, private wrapped/encrypted), config, and retention settings.
- **StaffMember** — belongs to a Business; has a personal keypair and a role. The team private key is wrapped to each staff member's key so any of them can unlock it.
- **Visitor** — an end user of the client's site; identified by a session/anon ID and a public key. May be persistent (logged-in) or ephemeral (anonymous).
- **Conversation** — links a Visitor and a Business (and optionally an AI participant); holds participant keys and status.
- **Message** — belongs to a Conversation; stores **ciphertext**, sender ID, timestamp, and delivery/read state. No plaintext column exists anywhere.
- **AdminCode** — credential that gates dashboard access and unlocks the staff key material in-browser.

---

## Security Model

- **End-to-end encryption.** Keypairs are generated client-side; private keys never leave the device unencrypted. The server stores only public keys and wrapped (encrypted) private keys it cannot open.
- **Transport security.** All traffic runs over TLS (HTTPS / WSS) via Caddy, layered under the application-level E2EE.
- **Authentication.** WebSocket connections and API calls are authenticated; the admin code maps to credentials that both authorize dashboard access and unlock the team key.
- **Rate limiting & abuse control.** Redis-backed rate limiting on message sends and connection attempts, with per-business and per-visitor limits to blunt spam and flooding.
- **Key recovery.** Because lost keys mean unreadable history under true E2EE, the admin can hold an **encrypted key backup** restorable with a recovery passphrase — so a forgotten code doesn't destroy conversation history.
- **Data minimization.** The server keeps only what routing and persistence require. Retention windows are enforced by Celery purge jobs that delete ciphertext outright.

---

## Deployment

- **Containerized** with Docker Compose: separate services for the API, the Channels/WebSocket relay (ASGI), Celery workers, Redis, and PostgreSQL.
- **Hosted on Hetzner**, fronted by **Caddy** for TLS termination and reverse proxying to the API, WSS relay, and dashboard.
- **SDK published to npm** as `@urbantrends/sitechat`, versioned with semver so clients can pin and upgrade safely.
- **CI/CD via GitHub Actions** — automated build, test, SDK publish, and service deploy on merge.
- The admin dashboard deploys as part of the UrbanTrends site under the `/tools/sitechat/` route.

---

## Crypto Spec (decided)

This is the concrete scheme. The agent should implement exactly this — not substitute its own.

**Library:** `libsodium` everywhere — `libsodium-wrappers` (WASM) in the browser/SDK, `PyNaCl` server-side only where strictly needed (the server does **not** encrypt or decrypt message content). No hand-rolled crypto, no other primitives.

**Keys**
- Every **visitor** generates an X25519 keypair on first load. The secret key is stored in **IndexedDB**, scoped to the site origin; the public key is registered with the API.
- Every **business** has one X25519 **team keypair**. The team *public* key is stored in plaintext server-side. The team *secret* key is stored server-side **encrypted** and is never readable by the server.

**Message encryption — sealed boxes both directions**
- Visitor → staff: `crypto_box_seal(message, team_public_key)`. The server stores and relays the resulting ciphertext.
- Staff → visitor: `crypto_box_seal(message, visitor_public_key)`. The visitor decrypts with their secret key.
- Sealed boxes are used deliberately: the recipient needs only their own keypair to decrypt, sender identity comes from authenticated session metadata (not the crypto), and there's no nonce/state to manage. Plaintext is UTF-8; ciphertext is stored/transmitted base64-encoded.

**Admin code format:** `{business_id}.{secret}` — a single copy-pasteable string. `business_id` is the public ID returned by `POST /api/businesses/` and is used by the server to look up the business and serve its (non-secret) salts; `secret` is the ≥256-bit high-entropy portion the client uses to derive both the wrapping key and the auth verifier. The client splits on the first `.`. The server only ever receives `business_id` and the derived auth verifier — never `secret`. The recovery passphrase stays word-only (BIP39-style); the `business_id` is supplied separately at recovery time (from the admin code or a recovery link).

**Unlocking the team secret key (the admin-code flow) — zero-knowledge**
1. At signup, everything is generated **in-browser**: the team keypair, a high-entropy **admin code**, and a **recovery passphrase**. The admin code and recovery passphrase are shown to the user **once** and are **never transmitted** to the server.
2. From the admin code, derive **two** values via `crypto_pwhash` (**Argon2id**, `MODERATE`), each with its own random 16-byte salt and a distinct domain separator:
   - a **wrapping key** — used locally to wrap/unwrap the team secret key; never leaves the device.
   - an **auth verifier** — sent to the server so it can authenticate dashboard logins without ever seeing the code.
3. The team secret key is wrapped with `crypto_secretbox` (XSalsa20-Poly1305) under the wrapping key. A **second** wrapped copy is produced under a wrapping key derived the same way from the recovery passphrase.
4. The client sends to the server: team **public** key, **both wrapped** secret-key copies, all salts, nonces, and the **auth verifier**. The server never receives the admin code, the recovery passphrase, the wrapping keys, or the unwrapped secret key.
5. **Dashboard login:** staff enters the admin code → client re-derives the auth verifier and sends it → server compares to the stored verifier → on success, client re-derives the wrapping key, fetches the wrapped secret key, unwraps it **in the browser**, and decrypts conversations locally.

**Recovery (cheap, included in MVP)**
- The **recovery passphrase** is generated client-side at signup (high-entropy, e.g. a 12-word / 256-bit phrase), shown once, and never transmitted. The second wrapped copy of the team secret key (above) is what it restores.
- If the admin code is lost, the recovery passphrase restores access. If both are lost, history is permanently unreadable — and the UI must say so plainly at signup.
- **Recovery authorization & outcome (implemented).** Because the server is zero-knowledge it can't verify the passphrase directly, so signup also derives and stores a **recovery auth verifier** (Argon2id from the passphrase, its own 16-byte salt + domain separator — symmetric to the admin auth verifier). Recovery: client derives the recovery verifier → server checks it → returns the recovery-wrapped team key + a session token → client unwraps the team key in-browser. The outcome is an **admin-code reset**: the client generates a brand-new admin code, re-wraps the *same* recovered team key under it, and POSTs the new admin-side material (`/reset-admin/`, authenticated by the recovery session). The team keypair and the recovery copy are untouched (the passphrase keeps working); all existing sessions are revoked and a fresh one is issued.

**Transport:** All traffic over TLS — HTTPS for the API, WSS for the relay — terminated at Caddy. This sits *under* the application-level E2EE, not instead of it.

**Team-key model for MVP:** single shared team key (above). Accepted tradeoff: revoking one staff member means rotating the admin code and re-wrapping. Per-staff key wrapping for granular revocation is explicitly a v2 item, not MVP.

---

## MVP Build Scope (B2C only)

The first build is **B2C, one visitor ↔ one business, nothing else.** Everything below the line is deferred so the agent doesn't scaffold the whole vision.

**In scope**
- Embeddable **Widget SDK** (`@urbantrends/sitechat`, TypeScript + React + shadcn/ui): one chat thread between a visitor and the business.
- Visitor keypair generation + IndexedDB persistence.
- **WebSocket relay** (Django Channels + Redis) that authenticates connections and forwards ciphertext only.
- **Sealed-box E2EE** in both directions, exactly as specified above.
- **Business signup**: issues admin code (once), recovery passphrase (once); generates + wraps the team key client-side.
- **Admin dashboard** at `urbantrends.dev/tools/sitechat/` (Next.js + shadcn): enter admin code → unlock team key → conversation list → thread view → reply. Client-side decryption.
- **Ciphertext persistence** in PostgreSQL (no plaintext column anywhere).
- **Presence** (online/offline) and an optional typing indicator.
- **Off-channel notification** via Celery → email (Resend on `send.urbantrends.dev`) when no staff session is live.
- **Redis-backed rate limiting** on sends and connection attempts.

**Out of scope for MVP (later)**
- B2B, C2C, and B2AI / AI-assisted replies.
- Per-staff key wrapping and granular revocation.
- File / image attachments.
- Conversation assignment, routing, multi-team, agent handoff.
- Flutter mobile SDK.
- Search, analytics, and configurable retention beyond a sensible default.

**Minimal API surface (DRF)**
- `POST /api/businesses/` → create a business. Body carries client-generated crypto material only: team **public** key, **both wrapped** secret-key copies, salts, nonces, and the **auth verifier**. Returns **only a business ID**. The admin code and recovery passphrase are generated and displayed by the client and are **never sent**.
- `POST /api/businesses/{id}/auth/` → dashboard login. Client sends the **auth verifier** derived from the entered admin code; server compares to the stored verifier and returns a session token. The raw admin code is never transmitted.
- `GET /api/businesses/{id}/public-key/` → team public key (the widget needs it to encrypt).
- `GET /api/businesses/{id}/keys/` → authenticated: returns the wrapped team secret key + salt + nonce so the dashboard can unwrap it locally.
- `POST /api/visitors/` → register visitor public key, return visitor/session ID.
- `GET /api/conversations/` → staff: list conversations (authenticated).
- `GET /api/conversations/{id}/messages/?cursor=` → paginated ciphertext history.

**WebSocket message envelope (JSON)**
```json
{
  "type": "message | presence | typing | ack",
  "conversation_id": "uuid",
  "sender": "visitor | staff",
  "msg_id": "uuid",
  "ciphertext": "base64",
  "ts": "ISO-8601"
}
```
The relay treats `ciphertext` as opaque — it routes and persists, never inspects.

---

## Next Steps

1. ✅ E2EE key model and crypto scheme — **locked** (see Crypto Spec). Shared team key for MVP.
2. ✅ Recovery mechanism — **locked** (admin code + recovery passphrase, dual-wrapped team key).
3. Scaffold the monorepo: `sdk/` (npm package), `api/` (Django + DRF + Channels), `dashboard/` (Next.js). Wire Docker Compose, Redis, PostgreSQL.
4. Implement the Crypto Spec end-to-end and prove a single round-trip: visitor sends → server stores ciphertext → staff unlocks + decrypts + replies → visitor decrypts.
5. Build the dashboard inbox at `urbantrends.dev/tools/sitechat/`.
6. Ship the B2C MVP, then revisit B2AI assist mode and per-staff key wrapping.