# Pactly architecture

## Implemented foundation

Pactly adapts the [bootcamp starter](https://github.com/chrisshaddad/bootcamp-starter) to Express. The [logical ERD](Pactly_ERD.dbml) describes the proposed product model. The Prisma migrations cover users, organizations, memberships, sessions, and refresh tokens.

| Area                 | Responsibility                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`           | Next.js routes, shared workspace shell, and browser-local prototype features                                                        |
| `apps/api`           | Express health and readiness endpoints, environment validation, rate limiting, graceful shutdown, and local queue and storage tools |
| `packages/database`  | Prisma schema, migration, client generation and database client factory                                                             |
| `packages/contracts` | Shared Zod API schemas                                                                                                              |
| `infra` and Compose  | Loopback PostgreSQL with pgvector, persistent Redis, Mailpit, and private RustFS setup                                              |

The API exposes `GET /health` for liveness and `GET /ready` for PostgreSQL and Redis connectivity. Unavailable dependencies return `503` from readiness. The readiness check does not verify migration state. The BullMQ ping worker and producer are restricted to local Redis. RustFS initialization and the smoke test are separate commands.

The workspace layout restores the demo session and mounts the active screen. Feature views own their dialogs and local state. Contract library filters and comparison selection use URL parameters. Shared primitives and theme conventions are described in the [frontend guide](UI_COMPONENTS.md).

## API sessions

`POST /auth/login` accepts an email and password. `POST /auth/refresh` rotates the refresh cookie, `POST /auth/logout` revokes the current session, and `GET /auth/me` returns the current user. Use credentialed requests. POST requests require the configured `Origin` and `X-Pactly-CSRF: 1`. Cookies are HttpOnly and use SameSite=Lax. Use HTTPS and a same-site frontend/API deployment in production. For HTTP development, use `localhost` for both hosts, such as `http://localhost:4000` and `http://localhost:4001`.

Run `pnpm db:deploy` before starting the API. Fresh local setup generates `AUTH_JWT_SECRET`. If `apps/api/.env` already exists, add `AUTH_WEB_ORIGIN` as shown in the example and generate a 32-byte hex secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep the secret outside Git.

Access JWTs last up to five minutes and expire by the session deadline. PostgreSQL validates session state on every authenticated request. The session and refresh cookie expire seven days after login. Rotation keeps that original deadline. A replay revokes the session, including concurrent reuse, so a future client must coordinate refreshes across tabs and sign in again after revocation. Retain consumed digests until session expiry so replay remains detectable. Automated expiry cleanup and distributed login throttling are deployment follow-ups.

For real database tests, set `TEST_DATABASE_URL` to a disposable PostgreSQL database, run `pnpm db:deploy` with `DATABASE_URL` set to the same URL, then run `pnpm --filter @pactly/api test:auth`. The suite provisions and removes its own test user. CI runs it against a dedicated PostgreSQL service.

## Prototype data boundaries

Records and simulated memberships live in one `sessionStorage` snapshot for the current browser tab. Membership records drive demo permissions, and the role selector previews only roles at or below the current membership. Invitation acceptance happens within the demo. Mailpit is available for future integration.

PDF bytes live in origin-wide IndexedDB. Saves stage a key, store the PDF, then persist the record. The existing demo checks revisions before sensitive updates. Retired PDFs remain readable because another tab may still reference them. Failed or interrupted writes can leave staged keys or blobs. See [browser storage retention](../README.md#demo-pdf-retention) and [rollback](../README.md#demo-session-rollback).

## Backend integration checklist

- **Tenant authority.** Connect API sessions to the frontend and add active membership checks and tenant-scoped queries. Make invitation acceptance, role changes, and last-owner checks transactional. Verify cross-tenant denials with integration tests.
- **Contract and template records.** Persist metadata, document versions, status history, and deletion state in PostgreSQL. Use concurrency checks to reject stale writes. Decide retention and erasure rules, and define whether templates need versioning and approval.
- **Object storage.** Resolve document IDs from authorized tenant metadata before reading or writing RustFS. The storage module builds `organizations/<organizationId>/<objectId>` keys. Credentials can span organizations, so callers must enforce tenant checks. Provision a private bucket and verify its access policy. Reconcile failed uploads and retire objects only after reference ownership is established.
- **Storage capacity and isolation.** Move browser records and PDFs to PostgreSQL and RustFS. Define per-tenant limits and recovery for failed writes so large reference text or abandoned uploads cannot block unrelated work.
- **Processing and AI.** Add PDF parsing and decide OCR policy, provider, and embedding dimensions. Use authorized, versioned BullMQ jobs with bounded retries and idempotency. Bind results and citations to the source version. Keep extraction proposals reviewable, and test tenant-scoped retrieval and citation accuracy.
