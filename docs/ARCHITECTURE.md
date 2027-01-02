# Pactly architecture

## Implemented foundation

Pactly adapts the [bootcamp starter](https://github.com/chrisshaddad/bootcamp-starter) to Express. The [logical ERD](Pactly_ERD.dbml) describes the proposed product model. The Prisma migrations cover identity, sessions, registration, organizations, memberships, invitations, organization creation requests, contracts, tags, contract status history, versioned contract documents and versioned templates. Account mode supports contract metadata management, rich-text authoring, status history and the template library.

| Area                 | Responsibility                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`           | Next.js routes, shared workspace shell, and browser-local prototype features                                                                               |
| `apps/api`           | Express health and readiness endpoints, environment validation, rate limiting, graceful shutdown, the background worker, and local queue and storage tools |
| `packages/database`  | Prisma schema, migration, client generation and database client factory                                                                                    |
| `packages/contracts` | Shared Zod API schemas                                                                                                                                     |
| `infra` and Compose  | Loopback PostgreSQL with pgvector, persistent Redis, Mailpit, and private RustFS setup                                                                     |

The API exposes `GET /health` for liveness and `GET /ready` for PostgreSQL and Redis connectivity. Unavailable dependencies return `503` from readiness. The readiness check does not verify migration state. The worker process extracts text from template PDFs. Its BullMQ ping job is restricted to local Redis and never runs in production. RustFS initialization and the smoke test are separate commands.

The workspace layout chooses account mode by default. An explicit `?mode=demo` choice installs the browser-local provider for that tab. Account mode restores API identity and organizations before rendering the shared shell. Deferred workspace screens show availability messages. Feature views own their dialogs and local state. Shared primitives and theme conventions are described in the [frontend guide](UI_COMPONENTS.md).

The web client in `apps/web/lib/api-client.ts` composes domain endpoints around a shared HTTP transport. Session coordination stays in the auth feature. Shared schemas live in domain modules under `packages/contracts/src` and are exported through the package root. On the API, organization middleware resolves membership and transaction helpers recheck authority after locking the organization.

Account workspaces scope their query client to the current user, session revision, organization and role. The contract library, each detail route and the template library own their caches, so reentry requires a fresh read even when offline. Switching scope or signing out clears private cached data. Members and invitations have separate query keys. Only Owners load invitations. Membership writes refresh both lists because offboarding may revoke invitations. Invitation writes refresh only invitations. Mutations never retry automatically. Template writes refresh the template list. A temporary refresh failure keeps the loaded list and any open draft, while lost access hides the list. Template details and files are read on demand and are not cached. Settings reads the organization from the session snapshot and applies successful patches there, keeping local drafts separate.

## API sessions

`POST /auth/login` accepts an email and password. `POST /auth/refresh` rotates the refresh cookie, `POST /auth/logout` revokes the current session, and `GET /auth/me` returns the current user. Use credentialed requests. Writes require the configured `Origin` and `X-Pactly-CSRF: 1`. Cookies are HttpOnly and use SameSite=Lax. Use HTTPS and a same-site frontend/API deployment in production. For HTTP development, use `localhost` for both hosts, such as `http://localhost:4000` and `http://localhost:4001`.

Run `pnpm db:deploy` against the API's database before starting the API. Readiness checks connectivity, so verify that migration deployment succeeded before sending traffic. Fresh local setup generates `AUTH_JWT_SECRET`. If `apps/api/.env` already exists, add `AUTH_WEB_ORIGIN` as shown in the example. Generate a 32-byte hex secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and save the result as `AUTH_JWT_SECRET` in `apps/api/.env`. Keep the secret outside Git.

Access JWTs last up to five minutes and expire by the session deadline. PostgreSQL validates session state on every authenticated request. The session and refresh cookie expire seven days after login. Rotation keeps that original deadline. A replay revokes the session, including concurrent reuse or a retry after a lost refresh response. Retain consumed digests until session expiry so replay remains detectable. An API-only rollback leaves session rows in place. Unexpired sessions can resume when the auth-enabled API returns with the same database and signing key.

The browser calls the Express origin configured by `NEXT_PUBLIC_API_URL` with credentials. Use the same hostname locally for both services, with `AUTH_WEB_ORIGIN` set to the exact web origin. Deploy to same-site HTTPS origins and preserve the public `/auth` path for the scoped refresh cookie. The browser never reads either credential cookie.

Account mode uses Web Locks on the configured frontend origin to serialize login, refresh, and logout across tabs. A waiting tab checks `/auth/me` after taking the lock and refreshes only after a `401`. Login, refresh and `/auth/me` return a session ID for coordination. Credentials stay in HttpOnly cookies. An interrupted or uncertain refresh requires explicit sign-in.

Before sending logout, the browser records a unique operation ID, its account revision, and the API session ID in shared local storage. This preserves the retry after an interruption or rejected sign-in. Express verifies the requested session ID against the cookies before revoking or clearing them. An acknowledged replacement login or logout clears the pending operation. Older browser builds stored unbound logout markers. After upgrading, those markers require sign-in because they cannot identify a safe retry.

Account changes invalidate stale revisions before account writes and remount the shell. Organization changes reset the workspace content and keep focus in the switcher. Account mode requires a secure context or localhost and a browser with Web Locks and local storage enabled.

Contract reads hold the session lock through identity validation and the request. A queued logout records its operation and starts revocation only after acquiring that lock. Each fetch has a 15-second active-time timeout, but the queue has no overall deadline. Superseded library loads still validate the session and then skip list and tag requests. A read already in progress can delay logout. A follow-up should explore cancelling queued reads or shortening their lock duration while preserving cookie and account revision binding across tabs.

Registration and sign-in use the same trimmed, lowercase email format. PostgreSQL requires canonical email storage and the existing unique index prevents duplicates. The migration locks writes to `users`, checks for collisions, and normalizes rows in one transaction. If it halts, review the affected accounts with their owners and resolve the conflicting addresses explicitly. Set `DATABASE_URL` in the command environment to the affected database, then run `pnpm --filter @pactly/database exec prisma migrate resolve --rolled-back 20261221090000_normalize_user_emails` from the repository root. With the same `DATABASE_URL`, run `pnpm db:deploy`. The migration preserves account IDs, memberships, and sessions.

Rate limits use the direct peer address. Before exposing the API behind an HTTPS proxy, configure client identification and throttling for that deployment, ensure the proxy replaces untrusted forwarding headers, and verify independent limits through the actual edge. Proxy topology, distributed counters, and automated session expiry cleanup are deployment follow-ups.

Trusted CORS preflights for the auth and organization APIs are validated before the global request limiter. Actual requests still pass through their rate limits and the origin and CSRF checks. Trusted browser clients can read `Retry-After` from throttled responses.

Unexpected API failures return a generic error with a server-generated `X-Request-ID` when headers can still be sent. Server diagnostics record that ID, the registered route template, the method, and the error status. They exclude request contents and exception details. Persisted profile and organization text rejects NUL characters at the API boundary with a validation error.

For integration tests, set `TEST_DATABASE_URL` to a disposable PostgreSQL database and run `pnpm db:deploy` with `DATABASE_URL` set to the same database. Both commands build the API's workspace dependencies.

- For authentication, onboarding, organization management, invitations and contracts, set `TEST_SMTP_PORT` and `TEST_MAILPIT_URL` for a disposable Mailpit instance and run `pnpm --filter @pactly/api test:auth`.
- For templates, set `TEST_S3_ENDPOINT`, `TEST_S3_ACCESS_KEY_ID` and `TEST_S3_SECRET_ACCESS_KEY` for a disposable RustFS instance and `TEST_REDIS_URL` for disposable Redis. Run `pnpm --filter @pactly/api test:templates`. CI provisions all four services.

## API organization onboarding

| Endpoint                             | Behavior                                                                                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register/request`        | Accepts `{ email }`. Returns `202` with `{ accepted: true }` for both new and existing addresses. An eligible address receives a registration code.                                                                     |
| `POST /auth/register`                | Accepts `{ email, token, password, name, organization: { name, description? } }`. Consumes the code and creates the user, organization, and first Owner together. Returns `201`. Sign in separately to start a session. |
| `POST /organizations`                | Accepts `{ requestId, name, description? }` from a signed-in user. Returns `201` for a new organization and `200` for an accessible result of a matching request.                                                       |
| `GET /organizations`                 | Lists the caller's non-deleted organizations with their role in each one.                                                                                                                                               |
| `GET /organizations/:organizationId` | Returns an accessible organization. Missing, deleted, and inaccessible organizations return the same `404`.                                                                                                             |

Registration codes expire after 15 minutes. PostgreSQL stores only their digests in a registration-specific table keyed by normalized email. A repeat request during that window keeps the existing code usable. The request step stores no credentials or account records. The recipient supplies their password when redeeming the code. Argon2id hashes passwords of at least 15 characters. Auth and organization routes share CORS and CSRF protection. Each direct peer can request five emails and make ten completion attempts per 15 minutes.

An existing account keeps its current credentials and nullable `emailVerifiedAt` value. The migration leaves legacy verification timestamps empty. Invitation acceptance requires an existing account's matching verified email or proof from the invitation email when creating a new account.

Generate one UUID per organization creation intent. PostgreSQL commits the request ID, normalized input, organization, and Owner membership together. Identifiers are scoped to the authenticated user. A replay with different input returns `409`. A replay checks current membership before returning an organization and returns `404` if it is no longer accessible. The web app keeps each request in per-tab session storage. A confirmed result or terminal replay error clears only its own request ID. An unreadable entry blocks new submissions so it cannot be overwritten. A new tab or cleared browser storage cannot reconstruct the previous intent. Keep creation records while their IDs may still be retried. Apply the migration and deploy the web and API changes together because authenticated creation now requires a request ID.

Local SMTP defaults to Mailpit on loopback port `1025`. Read the code in the Mailpit inbox and submit it to the completion endpoint. Production requires `SMTP_HOST` and `SMTP_FROM`. Configure `SMTP_SECURITY` as `starttls` (default in production) or `tls` and set `SMTP_PORT` when it differs from the mode's default. Set both `SMTP_USER` and `SMTP_PASSWORD` when the relay requires authentication. The API attempts SMTP delivery in-process. The generic response acknowledges the request before delivery finishes. A failed send releases its code for retry. If the process exits during delivery, request a replacement after the code expires. Persistent delivery retries and periodic cleanup of expired codes are deployment follow-ups.

Authenticate first, then resolve the organization from the route ID and the caller's current membership before applying any role restriction. Each resource query must also filter by the resolved tenant.

## API organization management

| Endpoint                                                      | Access and behavior                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /organizations/:organizationId/members`                  | Any current member may list the organization's memberships and their user names and email addresses.                      |
| `PATCH /organizations/:organizationId/members/:membershipId`  | Owners may change a membership's role with `{ role }`. Returns the updated member.                                        |
| `DELETE /organizations/:organizationId/members/:membershipId` | Owners may remove a membership. Returns `204` and preserves the user's account and other memberships.                     |
| `PATCH /organizations/:organizationId`                        | Owners may update `name`, `description`, or both. Send `description: null` to clear it. Returns the updated organization. |

An Owner can demote or remove their own membership when another Owner remains. A change that would leave the organization without an Owner returns `409`. Editors and Viewers receive `403` for management writes. Missing memberships and inaccessible or deleted organizations return `404`.

Management writes acquire a PostgreSQL lock on the organization row before rechecking the actor's current membership and role. Role changes and removals check the last-owner rule under that same lock. Invitation management and redemption follow the same locking order.

## API organization invitations

| Endpoint                                                          | Behavior                                                                                                                                                  |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /organizations/:organizationId/invitations`                 | An Owner sends an invitation with `{ email, role }`. Returns `201` with invitation metadata.                                                              |
| `GET /organizations/:organizationId/invitations`                  | An Owner lists invitations and their pending, expired, accepted, or revoked state.                                                                        |
| `DELETE /organizations/:organizationId/invitations/:invitationId` | An Owner revokes a pending invitation. Returns `204`.                                                                                                     |
| `POST /auth/invitations/accept`                                   | A signed-in user submits `{ token }`. Their current verified email must match the invitation.                                                             |
| `POST /auth/invitations/register`                                 | A new recipient submits `{ token, name, password }`. Pactly uses the invited address and creates the account and membership together. Sign in separately. |

Invitations can grant Owner, Editor, or Viewer and expire after seven days. Tokens are sent by SMTP and stored only as digests. The API uses the organization lock to prevent duplicate pending invitations in the same tenant and to serialize redemption and revocation. Redemption consumes the token in the same transaction as the membership write. If a matching membership already exists, its role is preserved. Legacy accounts with unverified addresses keep their credentials and memberships and cannot redeem invitations until a separate email-verification flow is available.

Use the code from the Mailpit inbox for local requests. Creation and both redemption endpoints have separate direct-peer limits of ten attempts per 15 minutes. They use the existing CORS and CSRF checks. SMTP delivery is attempted once after commit in the API process. A successful create response acknowledges the invitation record. If delivery fails or is uncertain, an Owner can revoke the pending invitation and issue another. Durable delivery, retries, and an outbox are outside this API.

The account workspace checks the session revision under its existing cross-tab lock before administrative requests and scopes each request to the selected organization. Switching workspaces unmounts the old administration screen. The app reloads memberships after a self-role change or self-removal and after accepting an invitation. Invitation codes are entered into forms and kept out of URLs and browser storage. After an uncertain invitation create, the original tab keeps the recipient, role, and previously seen invitation IDs scoped to the account and organization. Checking the current list can identify a new record without repeating the write. A missing record cannot confirm that an in-flight request failed. Unreadable entries require checking the list and explicitly dismissing the saved attempt. The API prevents duplicate pending invitations.

Demoting or removing an Owner revokes every pending invitation they issued in that organization within the same locked transaction. Other issuers and organizations keep their invitations. Accepted, expired, and previously revoked records retain their history, and restoring the Owner role leaves prior revocations in effect. If redemption commits before offboarding takes the lock, the resulting membership remains in place and can be managed separately. If offboarding commits first, the former Owner loses issuance authority and affected tokens can no longer be redeemed. A mail delivery already in progress may still arrive with a revoked token.

## Record revisions and document versions

`Contract.version` and `Template.version` guard writes to the parent records. Metadata edits and soft deletion advance the record revision without adding a document. Each parent has its own sequence of immutable document content versions. The latest document has the highest `versionNumber`, which can differ from the record revision.

Prisma maps `ContractDocumentVersion` to `contract_documents` and `TemplateDocumentVersion` to `template_versions`. Both parents expose `documentVersions`. The model names are internal. The API still returns the current agreement or template document metadata and uses the document version ID for template downloads.

## API templates

`GET /organizations/:organizationId/templates` lists the organization's non-deleted templates by name for any current member. Each template includes metadata for its highest version number, or `latestVersion: null` when it has no versions. Storage keys, document content, and processing errors are omitted. Missing, deleted, and inaccessible organizations return the same `404`.

`POST /organizations/:organizationId/templates` lets Owners and Editors create a template with its first version. Returns `201` with `{ template }` in the list format. Send `multipart/form-data` with `sourceType`, `name`, and an optional `description`. A `text` template adds `contentText` of up to 200,000 characters. Line breaks are stored and counted as a single LF. A `pdf` template adds one `file` of up to 20 MB, and a larger file returns `413`. The file needs a `.pdf` name, a PDF or generic binary type, a PDF header, and an end-of-file trailer. Before storage, QPDF checks the document structure with recovery disabled. Malformed PDFs return `400`. Download filenames are sanitized and their extension follows the document type. Text templates may also use JSON within the API's 100 KB body limit. PDF versions stay `pending` until the worker [extracts their text](#pdf-text-extraction).

| Endpoint                                                            | Access and behavior                                                                                                                                                                      |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /organizations/:organizationId/templates/:templateId`          | Any current member. Returns `{ template, contentText }`. `contentText` is the latest version's pasted text, or `null` for a PDF.                                                         |
| `GET /organizations/:organizationId/templates/:templateId/download` | Any current member. Streams the latest PDF or text through the API as an attachment. Add `?versionId=` to request a specific version of the template.                                    |
| `PATCH /organizations/:organizationId/templates/:templateId`        | Owners and Editors. Accepts JSON or `multipart/form-data` with `version` and any of `name`, `description`, and either `contentText` or a PDF `file`. Returns the updated `{ template }`. |
| `DELETE /organizations/:organizationId/templates/:templateId`       | Owners only. Send JSON `{ version }` to soft-delete the template. Returns `204`.                                                                                                         |

Each API process accepts two concurrent PDF uploads, shared by templates and contracts, through buffering and validation. Further multipart requests receive `503` immediately. The API closes the connection if the body is incomplete 60 seconds after admission, even if data keeps arriving. PDF validation then has its own 10-second deadline.

QPDF and PDF.js run in separate, short-lived processes. The API sends bytes only after the operating system applies a memory limit. Windows requires PowerShell and Job Objects, with committed memory limits of 512 MiB for QPDF and 896 MiB for PDF.js. Linux requires `/usr/bin/prlimit` from util-linux. Its address-space limits are 2.5 GiB and 3 GiB respectively, including Node's virtual reservations. The JavaScript heap limits remain 128 MiB and 512 MiB. Use a glibc-based Linux image for the QPDF worker. Its child environment sets `MALLOC_ARENA_MAX=2` to reduce allocator address-space reservations that blocked WebAssembly growth in CI. This setting applies only to Linux QPDF checks. These limits apply per parser. Each API process can run two QPDF checks and two PDF.js extractions at once. Each background worker process can run two more extractions. Budget for all replicas, parent processes, upload buffers and Windows helpers. Linux address space includes reservations and differs from resident memory. A lower container limit can still trigger an out-of-memory kill.

The parent enforces parsing deadlines and terminates the child on timeout. An abrupt parent exit can leave a parser running because neither the Windows job nor the Linux launcher guarantees termination on parent exit.

Template summaries include a positive integer `version` and an `updatedAt` timestamp. Send the record version reviewed in the edit or delete dialog. JSON requires a number. Multipart updates send decimal digits. Missing or invalid versions and legacy `expectedUpdatedAt` requests return `400`. Under the exclusive organization lock, the API rechecks permissions and compares the version before writing. Stale writes return `409` with `template_version_conflict`. The editor retains the draft until the user explicitly loads the latest version.

Every successful update or soft deletion increments the record version. Only a new PDF or changed text advances the separate document version number. Downloads still use the document version ID. Earlier versions and their files are kept, including after deletion. Missing and deleted templates, and templates from another organization, return the same `404`.

**Rollout.** Pause template writes and drain old API instances before applying `20261229120000_template_record_version`. Existing and new templates start at 1. Deploy the updated API everywhere, then the web client, before resuming writes. Old API instances would ignore the new counter and allow unversioned deletions. Old clients must reload to send the required version. Never mix old and new writers, including during rollback.

The API uploads the PDF under its version ID, then rechecks the actor's role and saves the records in one transaction. If the upload or transaction fails, it deletes the object after confirming that no version refers to it. An interrupted process or failed cleanup can leave an unreferenced object. A failed cleanup is logged with its object ID. PDF uploads and downloads require valid `S3_*` settings and an existing bucket. Without valid settings, the API logs the affected setting names at startup and returns `503` for PDF transfers. Text templates and all other routes keep working.

## PDF text extraction

The API saves an uploaded template PDF as `pending` and queues a BullMQ job after the transaction commits. A separate worker process reads the PDF from RustFS, extracts the text with PDF.js and saves one `template_version_pages` row per page together with the `completed` status. Pages without text are saved as empty strings so page numbers match the file. Each document version keeps its own pages.

| Endpoint                                                               | Access and behavior                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /organizations/:organizationId/templates/:templateId/text`        | Any current member. Returns `{ versionId, versionNumber, processingStatus, error, pages }` for the latest version, or for `?versionId=`. `pages` holds `{ pageNumber, text }` entries once the status is `completed`. Text templates return `404`. |
| `POST /organizations/:organizationId/templates/:templateId/text/retry` | Owners and Editors. Queues the latest PDF again after a failure and returns `202`. Returns `409` if it has not failed.                                                                                                                             |

Problems with the document fail at once with a message that members can read: no text (usually a scan), password protection, unreadable content, a missing stored file, more than 1,000 pages or 2,000,000 characters, or more than 60 seconds of parsing. OCR is not supported. Right-to-left text such as Arabic can be saved in visual instead of reading order, depending on how the PDF was produced. Handle this before relying on it for search or AI. Other errors, such as a storage outage, are retried up to five times with increasing delays before the version is marked `failed` with a general message. Logs contain event names and version IDs only.

Every retry raises `extraction_attempt` on the version. The job ID combines the version ID and attempt, so each attempt has at most one job. Jobs carry only the tenant ID, version ID and attempt. Before reading and before saving, the worker checks that the attempt is current, that the version is unfinished and that its template and organization are not deleted. A late failure or result of an earlier attempt therefore changes nothing. Repeating a job is safe. At startup and every 30 seconds, the worker queues unfinished PDF versions that have no job. This covers uploads and retries made while Redis was unavailable and those from before extraction existed.

PDF.js uses the process limits described above. Each worker process handles two PDFs at a time.

**Rollout.** Apply `20261230100000_template_version_pages`, deploy the API, then start the worker with `DATABASE_URL`, `REDIS_URL` and the `S3_*` settings. Existing PDF templates are processed when it starts. Without a worker, uploads still succeed and stay `pending`.

## API contracts

| Endpoint                                                      | Access and behavior                                                                                             |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET /organizations/:organizationId/contracts`                | Any member lists contracts. Returns `{ contracts, total, page, pageSize }`.                                     |
| `POST /organizations/:organizationId/contracts`               | Owners and Editors create a contract. Returns `201` on creation or `200` on an authorized replay.               |
| `GET /organizations/:organizationId/contracts/:contractId`    | Any member reads a contract with its status history.                                                            |
| `PATCH /organizations/:organizationId/contracts/:contractId`  | Owners and Editors change any fields. Requires the `version` last read. Send `null` to clear an optional field. |
| `DELETE /organizations/:organizationId/contracts/:contractId` | Owners delete a contract. Send `{ version }` from the last read. Returns `204`.                                 |
| `GET /organizations/:organizationId/tags`                     | Any member lists the tags used by current contracts.                                                            |

The list accepts `search` (title or counterparty), `status`, repeated `tag` values (any match), an inclusive `expiryFrom` and `expiryTo` range, `sort` (`title`, `expiryDate`, or `updated`), `direction`, `page`, and `pageSize` (default 8, maximum 100). Contracts without an expiry date sort last. Dates use `YYYY-MM-DD` and amounts are decimal strings.

Search accepts up to 250 trimmed characters. Select at most 20 tags of up to 80 normalized characters each. Reversed expiry ranges and invalid filters return `400`. Account links carry `organizationId` on both the library and detail pages. The workspace resolves it against current memberships and shows an unavailable workspace when access is missing. The API independently checks membership. The library keeps controls available during a request and displays rows and pagination only for the matching filters. The account expiry window and remaining days use UTC calendar dates.

Contracts that are missing, deleted, or in another organization return the same `404`. Contract writes hold a shared lock on the organization row while they recheck the actor's role. They can run alongside each other, and wait for membership and organization changes. Edits and deletions lock the contract and return `409` with code `contract_version_conflict` when its `version` is stale. Date order and value/currency rules are checked against the merged record.

Saving an active contract whose expiry date has passed (in UTC) stores it as expired. History records creation and each status change, with no user for system expiry. There is no scheduled expiry job, so an unedited contract stays active after its date. Deletion sets `deleted_at` and keeps the record and its history. Tag names ignore case within an organization and keep their first spelling. The account editor escapes literal commas and backslashes. Create and edit forms check the encoded JSON body against the 400 KiB limit, including the request ID or version.

Detail reads use a repeatable-read snapshot for the contract, tags and history. History is ordered by the contract version recorded in the same transaction as the status change. Older events receive sequential positions in their previous display order with creation first. The original revisions of older events cannot be recovered from timestamps alone.

### Account contract management

The account form uses React Hook Form and the shared Zod schema. It submits raw decimal strings and converts blank optional fields to null. The library and history share presentation with the demo. Account mode supports manual metadata entry and optional rich-text agreements. Edit and delete dialogs retain the version the user reviewed. A conflict requires an explicit reload before another attempt. For contract details, the reload reapplies the user's changed fields to the latest version and names those that both sides changed. Edits, status changes and deletions without a definite answer warn that they may have been saved.

The account contract provider owns an in-memory TanStack Query client keyed by session revision, organization and role. Keys include the user, revision, organization and resource, plus filters or contract ID where applicable. Leaving the scope clears the client. Mutations update or remove the affected detail and invalidate the tenant's lists and tags. Superseded reads check cancellation after acquiring the session lock. Mutations have no automatic retries.

Account creates include a UUID `requestId`. The additive `20261225100000_contract_creation_intents` migration stores this key and a digest of the validated payload on the contract. The unique index scopes the key to the creator and tenant. A competing insert rolls back, rechecks authority and returns the current record for the same payload. Reuse with different details returns `409 contract_creation_conflict`. A deleted result returns `404 contract_creation_unavailable`. Older clients can omit the key, without retry protection.

Deploy the migration and updated API before enabling account forms. The initiating tab keeps an unresolved creation payload in sessionStorage under the API origin, user and organization. Reopening the form allows an explicit retry of the same request. A confirmed result or terminal replay error clears the stored payload. Closing the tab or clearing browser storage can lose the retry key.

### Contract history rollout

Deploy `20261224100000_contracts` before `20261224110000_contract_integrity`. The second migration backfills history and makes `contract_version` mandatory. Older API instances omit that column, so contract creation and status changes would fail after migration. The corrected API also requires the new column for detail reads.

For an upgrade, stop traffic to the old contract API and drain in-flight writes. Run `pnpm db:deploy` against the target database, verify both migrations, then start the corrected API and check creation, status changes and history reads before restoring traffic. Do not roll back to the old contract API against the upgraded schema.

### Future document ingestion

PDF uploads are staged within the organization, as described in [Contract PDFs](#contract-pdfs). AI will suggest metadata for user review. A contract will be created only after the user confirms the required title and counterparty. Both fields remain required in PostgreSQL. The confirmed document is then linked as a contract document version.

## Prototype data boundaries

Records and simulated memberships live in one `sessionStorage` snapshot for the current browser tab. Membership records drive demo permissions, and the role selector previews only roles at or below the current membership. Demo invitations stay in the browser.

PDF bytes live in origin-wide IndexedDB. Saves stage a key, store the PDF, then persist the record. The existing demo checks revisions before sensitive updates. Retired PDFs remain readable because another tab may still reference them. Failed or interrupted writes can leave staged keys or blobs. See [browser storage retention](../README.md#demo-pdf-retention) and [rollback](../README.md#demo-session-rollback).

## Manual agreement authoring

Account workspaces support optional Tiptap agreements. Owners and Editors can write during creation or from the Document tab. Members can read the current agreement. Metadata-only records remain valid. The demo uses its own text and PDF workflow.

Deploy the contract_documents migration before the updated API, then deploy the web client. POST and PATCH accept an optional document. Omission preserves existing content. Creation replay includes the validated document in the digest. A document edit uses the observed contract version and the same transaction and locks as metadata. Identical JSON does not create a new document version. Status history remains separate.

GET /organizations/:organizationId/contracts/:contractId/document returns the contract version and the latest document or null. Lists and ordinary detail responses exclude the body. The API checks current membership and excludes deleted contracts. Rich text is stored in PostgreSQL as JSONB with server-derived text and completed processing status. PDFs use the same version sequence, as described below.

### Contract PDFs

| Endpoint                                                                | Behavior                                                                                                |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `POST /organizations/:organizationId/contracts/pdf-uploads`             | Owners and Editors. Takes one multipart `file`, stores it and returns `201` with `{ uploadId, pages }`. |
| `GET /organizations/:organizationId/contracts/:contractId/document/pdf` | Any current member. Streams the original PDF of `?versionNumber=` as an attachment, or the newest one.  |

An upload passes the template upload checks and is read with the same parser as [PDF text extraction](#pdf-text-extraction). It runs in the API because the member is waiting, so each process reads two PDFs at a time and answers `503` when busy. A PDF can have up to 200 pages and 60,000 characters and must be read within 30 seconds. Problems with the document return `422` with a readable message and store nothing. Contract requests can be up to 400 KiB, so an agreement of that length fits in any language. The web client refuses the rare text whose layout would still exceed it.

The API records the upload in `contract_uploads`, then writes the object to `organizations/<organizationId>/<uploadId>`. The web client turns the text into an editable agreement and fills only empty details from labelled lines. Dates, amounts or currencies that contradict each other are left empty, and the form lists the values found so the user can enter the correct one. Contract creates and edits send `documentUploadId` with the reviewed `document`. The save deletes the upload row and creates a `pdf` document version with the same ID in one transaction. An upload works once, for the member who made it, in the same organization. Otherwise the save returns `409` with `contract_upload_unavailable` and changes nothing. Later text edits create `rich_text` versions and keep the original PDF available. The Document tab requests the version it shows, so a replacement by another member never changes the file a viewer downloads.

Uploads expire after 24 hours according to the PostgreSQL clock. The worker removes expired uploads at startup and then hourly. If storage is unavailable, the row stays for the next run. PDFs of saved versions are retained, including after a contract is deleted.

**Rollout.** Apply `20261230140000_contract_uploads`, then deploy the API and worker, then the web client.

Only paragraphs, headings (levels 1 to 3), line breaks, bold, italic, underline and up to two list levels are supported. The document is limited to 60,000 UTF-16 code units including derived list markers and separators. The entire UTF-8 JSON request is limited to 400 KiB. The tab stores the exact pending creation request before sending it. If storage is unavailable, creation stops before dispatch. A lost response can be retried with the same payload and ID.

## AI foundation

The server-side provider interface accepts a structured generation request and returns model provenance and token usage. The Ollama adapter uses the evaluated `qwen3.5:4b-q4_K_M` tag and reads its digest from the local model list when available. The digest describes the tag as observed before the request. Keep that tag fixed on the inference server throughout a run. The adapter has no provider fallback and returns classified errors without provider bodies, input text, or credentials.

The default context is 8,192 tokens and operators can configure 16,384. Pactly accounts for both messages, reserves 512 tokens for framing and safety, and reserves the requested output budget. The evaluated Qwen tokenizer uses byte-level BPE, so UTF-8 byte length is a conservative estimate for message text. The estimate can split a document sooner than the runtime tokenizer would. Budget against the exact rendered input, including labels or a schema if included in a message. The Ollama adapter disables prompt truncation and context shifting. Use a runtime that honors both settings. It requests structured decoding and Pactly validates the returned JSON independently. Oversized inputs and incomplete generations fail explicitly.

The saved agreement text supplies citations for rich text and reviewed PDF-derived agreements. Segments preserve the source's text and UTF-16 offsets. The verifier confirms an exact, unambiguous match within a segment and returns the version ID and half-open offsets. A verified quotation establishes where the text appears. Before displaying a claim, the Summary pipeline must check the relevant clauses together and preserve exceptions, conditions and party roles. Keep ambiguous dates as written, retain stated amounts and currencies without inferred conversions, and surface conflicting terms with evidence from both passages. Where the evidence leaves a claim uncertain, omit it or report the uncertainty.

### AI Summary persistence

Deploy the additive `20270101150000_ai_analyses` migration. It creates `ai_analyses` and `ai_analysis_requests`. The persistence services accept saved agreement versions with completed document processing and text. This phase implements the database lifecycle and authorization checks. HTTP endpoints, inference orchestration and the BullMQ worker follow in later PRs.

Run `pnpm --filter @pactly/api test:ai` with `TEST_DATABASE_URL` pointing to a disposable PostgreSQL database after applying migrations with `pnpm db:deploy` against that same database. CI uses the PostgreSQL service migrated by the authentication step.

Every accepted request gets a durable receipt keyed by tenant, actor and request UUID. Its fingerprint covers the contract, document version, action and retry target. Matching requests replay the assigned run under current authorization, even after the document changes. Reusing a key with other input returns a conflict. Requests targeting the same active analysis coalesce, and a database partial unique index enforces one active run per tenant, version and kind. Generate can reuse a completed run. Regeneration and manual retry create new runs when no eligible active run exists.

Reads default to the latest agreement version and can explicitly select an older version. They return the latest run state and the last completed result for the selected version separately. This preserves a completed summary while regeneration is pending or failed. Metadata-only edits preserve the selection. Saving different agreement content advances the version and leaves previous results historical. Shared schemas validate stored and returned results. Publication reconstructs the saved version's clauses and checks each claim against the complete extract and each citation against its segment, version, offsets and text.

### AI execution lifecycle

The execution service atomically claims due pending work, spends one durable attempt and sets a fresh execution token and a 60-second lease using the database clock. The execution service exposes lease renewal for a future worker. The caller must renew the lease while processing and stop on lost ownership. Lease renewal, publication and failure must match the current token, attempt and unexpired lease. These transitions run in short transactions and recheck current writer membership, deletion and source version. The requesting actor sponsors the run. When a writer makes a new request after its sponsor loses permission, the service cancels the old active run before resolving the new request.

The Ollama adapter defaults to a 240-second request timeout. The persistence service caps each attempt at 660 seconds for the approximately 528-second sectioned run. A run permits at most two attempts within 1,350 seconds after the first claim. Retryable provider failures and expired leases can requeue within that budget with a jittered delay of 15 to 30 seconds. The first claim must occur within one hour. Recovery or a fresh request for the same version settles overdue work before a new run can start. Replaying an existing receipt still returns its original run. The execution transaction locks the analysis row before checking the clock. The publication update checks the token, attempt, processing status and all three deadlines against PostgreSQL time after evidence validation.

## Backend integration checklist

- **Tenant authority.** Reuse current-membership checks and apply tenant predicates to upcoming contract, document, template, and AI resource queries.
- **Contract and template records.** Persist metadata, document versions, status history, and deletion state in PostgreSQL. Use concurrency checks to reject stale writes. Decide retention and erasure rules, and define whether templates need versioning and approval.
- **Object storage.** Resolve document IDs from authorized tenant metadata before reading or writing RustFS. The storage module builds `organizations/<organizationId>/<objectId>` keys. Credentials can span organizations, so callers must enforce tenant checks. Provision a private bucket and verify its access policy. Reconcile failed uploads and retire objects only after reference ownership is established.
- **Storage capacity and isolation.** Move browser records and PDFs to PostgreSQL and RustFS. Define per-tenant limits and recovery for failed writes so large reference text or abandoned uploads cannot block unrelated work.
- **Processing and AI.** Extend [PDF text extraction](#pdf-text-extraction) to contract PDFs and decide OCR policy, provider, and embedding dimensions. Use authorized, versioned BullMQ jobs with bounded retries and idempotency. Bind results and citations to the source version. Keep extraction proposals reviewable, and test tenant-scoped retrieval and citation accuracy.
