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

Run `pnpm db:deploy` against the API's database before starting the API. Readiness checks connectivity, so verify that migration deployment succeeded before sending traffic. Fresh local setup generates `AUTH_JWT_SECRET`. If `apps/api/.env` already exists, add `AUTH_WEB_ORIGIN` as shown in the example. Generate a 32-byte hex secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and save the result as `AUTH_JWT_SECRET` in `apps/api/.env`. Keep the secret outside Git.

Access JWTs last up to five minutes and expire by the session deadline. PostgreSQL validates session state on every authenticated request. The session and refresh cookie expire seven days after login. Rotation keeps that original deadline. A replay revokes the session, including concurrent reuse or a retry after a lost refresh response. Retain consumed digests until session expiry so replay remains detectable. An API-only rollback leaves session rows in place. Unexpired sessions can resume when the auth-enabled API returns with the same database and signing key.

Successful login revokes the previous session identified by the request cookies. The browser can still apply a late response that replaces or clears the new cookies. Before enabling browser auth, serialize login, refresh, and logout across tabs and recover from revocation by signing in again. Revocation applies to subsequent requests. A logout that encounters a database error must be retried while the session is still identifiable.

Registration and sign-in use the same trimmed, lowercase email format. PostgreSQL requires canonical email storage and the existing unique index prevents duplicates. The migration locks writes to `users`, checks for collisions, and normalizes rows in one transaction. If it halts, review the affected accounts with their owners, resolve the conflicting addresses explicitly, mark the failed migration as rolled back with `prisma migrate resolve --rolled-back 20261221090000_normalize_user_emails` against that database, and redeploy. The migration preserves account IDs, memberships, and sessions.

Rate limits use the direct peer address. Before exposing the API behind an HTTPS proxy, configure client identification and throttling for that deployment, ensure the proxy replaces untrusted forwarding headers, and verify independent limits through the actual edge. Proxy topology, distributed counters, and automated session expiry cleanup are deployment follow-ups.

For real database tests, set `TEST_DATABASE_URL` to a disposable PostgreSQL database, run `pnpm db:deploy` with `DATABASE_URL` set to the same URL, then run `pnpm --filter @pactly/api test:auth`. The command builds the API's workspace dependencies and runs the authentication and onboarding suites. CI runs them against a dedicated PostgreSQL service.

## API organization onboarding

| Endpoint                             | Behavior                                                                                                                                                                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`                | Accepts `{ email, password, name, organization: { name, description? } }`. Creates the user, organization, and first Owner together. Returns the account and organization with `201`. Sign in separately to start a session. |
| `POST /organizations`                | Accepts `{ name, description? }` from a signed-in user and creates an organization with that user as Owner.                                                                                                                  |
| `GET /organizations`                 | Lists the caller's non-deleted organizations with their role in each one.                                                                                                                                                    |
| `GET /organizations/:organizationId` | Returns an accessible organization. Missing, deleted, and inaccessible organizations return the same `404`.                                                                                                                  |

Registration hashes passwords with Argon2id, requires at least 15 characters, and allows five attempts per direct peer in 15 minutes. Auth and organization routes share their CORS and CSRF policies. A duplicate registration returns `409`. An email supplied at registration is unverified. Future invitation acceptance must verify the recipient's control of that address independently before granting access.

Authenticate first, then resolve the organization from the route ID and the caller's current membership before applying any role restriction. A member may read organization details as Owner, Editor, or Viewer. The role guard accepts the permitted roles for a specific operation. Future member and organization administration is Owner-only, while contract and template editing may allow Owner and Editor. Each resource query must also filter by the resolved tenant.

## Prototype data boundaries

Records and simulated memberships live in one `sessionStorage` snapshot for the current browser tab. Membership records drive demo permissions, and the role selector previews only roles at or below the current membership. Invitation acceptance happens within the demo. Mailpit is available for future integration.

PDF bytes live in origin-wide IndexedDB. Saves stage a key, store the PDF, then persist the record. The existing demo checks revisions before sensitive updates. Retired PDFs remain readable because another tab may still reference them. Failed or interrupted writes can leave staged keys or blobs. See [browser storage retention](../README.md#demo-pdf-retention) and [rollback](../README.md#demo-session-rollback).

## Backend integration checklist

- **Tenant authority.** Connect API sessions and organization access to the frontend. Reuse current-membership checks for tenant routes and apply tenant predicates to each resource query. Make verified invitation acceptance, role changes, and last-owner checks transactional.
- **Contract and template records.** Persist metadata, document versions, status history, and deletion state in PostgreSQL. Use concurrency checks to reject stale writes. Decide retention and erasure rules, and define whether templates need versioning and approval.
- **Object storage.** Resolve document IDs from authorized tenant metadata before reading or writing RustFS. The storage module builds `organizations/<organizationId>/<objectId>` keys. Credentials can span organizations, so callers must enforce tenant checks. Provision a private bucket and verify its access policy. Reconcile failed uploads and retire objects only after reference ownership is established.
- **Storage capacity and isolation.** Move browser records and PDFs to PostgreSQL and RustFS. Define per-tenant limits and recovery for failed writes so large reference text or abandoned uploads cannot block unrelated work.
- **Processing and AI.** Add PDF parsing and decide OCR policy, provider, and embedding dimensions. Use authorized, versioned BullMQ jobs with bounded retries and idempotency. Bind results and citations to the source version. Keep extraction proposals reviewable, and test tenant-scoped retrieval and citation accuracy.
