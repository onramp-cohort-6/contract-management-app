# Contracts CRUD: implementation plan

Status: Account metadata CRUD, history and manual agreements are implemented. PDF ingestion, AI and templates remain separate work.

## Goal

Members of an account workspace can list and view contracts stored in PostgreSQL. The API supports creation, editing and deletion according to membership roles.

## Scope

**Included:** contract details, tags, status changes with history, search, filters, sorting, pagination, role checks, tenant isolation, and the account-mode screens.

**Completed:** Manual rich-text authoring, editing and versioned preview in account mode. See [architecture](ARCHITECTURE.md#manual-agreement-authoring).

**Later work:** PDF upload and pasted text (`contract_documents` and RustFS), AI features, templates, dashboard figures, the scheduled expiry job, and the seed script. The seed script remains a course requirement.

## Demo behavior to carry over

| Demo behavior                                                 | Account mode in this plan                                                   |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Viewers read, Editors create and edit, Owners also delete     | Same, enforced by the API                                                   |
| Title and counterparty required, expiry not before effective  | Same, checked in Zod and PostgreSQL                                         |
| Any status can change to any other, and each change is logged | Same, written in one transaction                                            |
| Active with a past expiry date is saved as Expired by System  | Same on every write                                                         |
| Search on title and counterparty, any selected tag matches    | Same, run in SQL                                                            |
| Sort by title, expiry date, or updated, 8 rows per page       | Same, with empty expiry dates last                                          |
| "Expiring soon" means Active and due within 30 days           | Same, sent as `status=active` plus an expiry range                          |
| A stale edit or deletion is rejected                          | Same, using a `version` number                                              |
| Document, processing state, and AI panels                     | Document tab supports manual agreements. Processing and AI remain deferred. |
| Value is free text                                            | Changed to a decimal amount, with a currency when a value is set            |

## Implemented decisions

1. **Details first, documents next.** Saves work without a PDF or pasted text in this slice.
2. **Add an integer `version` column.** `ARCHITECTURE.md` asks for stale-write checks. The ERD and Prisma schema include this column.
3. **Keep `title` and `counterparty` required.** Future PDF uploads will be staged separately. AI will suggest metadata and the user will confirm both fields before contract creation.
4. **Soft delete, Owner only.** Set `deleted_at`. There is no restore screen in this slice.
5. **Tags ignore case.** "Services" and "services" are one tag, and the first spelling is kept.
6. **Expiry is applied on save only.** Until the scheduled job exists, an Active contract that passes its date still reads Active. Dates use UTC.

## Data model

The contracts migration creates the tables. The integrity migration adds versioned status history. See [rollout steps](ARCHITECTURE.md#api-contracts).

- `contract_status` enum: `draft`, `active`, `expired`, `terminated`.
- `contracts`: ERD columns plus `version integer not null default 1`.
- `tags`, `contract_tags`, `contract_status_history`: as in the ERD, with composite `(tenant_id, …)` foreign keys so a link cannot cross tenants.
- Indexes: `(tenant_id, id)` unique, `(tenant_id, status, expiry_date)`, and `(tenant_id, updated_at)`.
- Hand-written SQL in the migration, as `invitations_lifecycle_check` already does:
  - expiry date is not before effective date
  - value is not negative, and has a currency when present
  - unique index on `(tenant_id, lower(name))` for tags

## API

All routes sit under `/organizations/:organizationId` and reuse `requireAuth` and `requireOrganization`.

| Method and path                 | Roles         | Success                                       |
| ------------------------------- | ------------- | --------------------------------------------- |
| `GET /contracts`                | Any member    | `200 { contracts, total, page, pageSize }`    |
| `POST /contracts`               | Owner, Editor | `201 { contract } on creation, 200 on replay` |
| `GET /contracts/:contractId`    | Any member    | `200 { contract }` with status history        |
| `PATCH /contracts/:contractId`  | Owner, Editor | `200 { contract }`                            |
| `DELETE /contracts/:contractId` | Owner         | `204`                                         |
| `GET /tags`                     | Any member    | `200 { tags }` for the filter menu            |

- **List query:** `search`, `status`, `tag` (repeatable), `expiryFrom`, `expiryTo`, `sort`, `direction`, `page`, `pageSize` (default 8, maximum 100).
- **Create body:** `title`, `counterparty`, `status`, `effectiveDate`, `expiryDate`, `value`, `currency`, `paymentTerms`, `renewalTerms`, `notes`, `tags`. The optional document contains validated rich-text JSON. Account clients also send a UUID `requestId` for safe replay. Older callers may omit it.
- **Update body:** send the required `version` and at least one metadata field or a rich-text `document`. The document is optional and cannot be `null`. Omitting it preserves the existing agreement. Clearing an agreement is currently unsupported. Use `null` only to clear nullable metadata fields.
- **Delete body:** `{ version }` from the last read.
- **Formats:** dates are `YYYY-MM-DD`. Money is a decimal string, which avoids rounding in JavaScript.
- **Errors:** `400` invalid input, `401` signed out, `403` wrong role, `404` missing, deleted, or in another tenant, `409` with code `contract_version_conflict` for a stale edit or deletion.

### Write rules

Every write runs in one transaction:

1. Lock the organization row with `FOR SHARE`. Contract writes can run together, while role changes, which take `FOR UPDATE`, must wait.
2. Recheck the actor's membership and role.
3. For edits and deletions, lock the live contract by tenant and ID, check the submitted version, then increment it. Return `404` if the contract is gone and `409` if the version is stale.
4. Validate date order and value/currency against the merged record, because a PATCH may send only one of the pair.
5. Save tags and append a history row with the resulting contract version when the status changed. System expiry has no `changed_by`.

## Checklist

### PR #22: schema and shared types (`feat/contracts-schema`)

- [x] Add the enum and four models to `packages/database/prisma/schema.prisma`
- [x] Generate the migration, add the hand-written SQL, and review it
- [x] Apply it to a fresh database and to one with existing organizations
- [x] Add request, response, query, and params schemas to `packages/contracts/src/index.ts`, reusing `persistedText`
- [x] Add `contract_version_conflict` to the API error codes
- [x] Unit test the schemas: dates, money, value/currency pair, NUL characters, unknown fields, empty PATCH
- [x] Update `docs/Pactly_ERD.dbml` with `version` and the required fields

### PR #23: API (`feat/contracts-api`)

- [x] Add `withOrganizationRole` with allowed roles and a lock mode. `withOrganizationOwner` wraps it, so current callers are unchanged
- [x] Create `apps/api/src/contracts/service.ts` with list, get, create, update, remove, and listTags
- [x] Put the tenant and `deletedAt: null` filter in one shared helper
- [x] Put the expiry rule in a pure function and unit test it
- [x] Create `apps/api/src/contracts/router.ts` and mount it from the organization router and `index.ts`
- [x] Add `apps/api/test/contracts.integration.ts`, which CI picks up automatically, covering:
  - [x] create, read, update, and delete
  - [x] a member of tenant A gets `404` for tenant B's contract on read, update, and delete
  - [x] tenant B's contracts and tags never appear in tenant A's lists
  - [x] every role against every route
  - [x] two edits with the same version: one succeeds, one gets `409`
  - [x] a role downgrade during a write
  - [x] history rows for create, status change, and automatic expiry
  - [x] filters, sorting, page limits, and searches containing `%` or `_`
- [x] Document the endpoints in `docs/ARCHITECTURE.md`

### PR #24: account overview (`feat/contracts-web`)

- [x] Read tenant-scoped details and show metadata, tags and notes using the shared details card.
- [x] Handle missing records and preserve the workspace and filters on return.

### PR #25: account library (`feat/contracts-list`)

- [x] Read contracts and tags, debounce search, and support filters, sorting and pagination.
- [x] Share the library view with demo mode and reset account results on workspace changes.
- [x] Cover mapping, API requests and query translation in web tests. Update product workflows and browser checks.

### Integration corrections

- [x] Require the observed version for deletion in the API and client. Order history by contract version.
- [x] Preserve tenant links, hide stale rows during loading, validate filters and use UTC expiry dates.
- [x] Count account tag variants once and display the stored spelling.

### PR #27: account contract management

- [x] Reuse metadata controls with React Hook Form and shared Zod validation. Omit the document step.
- [x] Expose creation and editing to Owners and Editors, and confirmed deletion to Owners. Send the observed version and retain drafts on conflict until explicit reload.
- [x] Display history and scope TanStack Query reads and invalidation to the active account and workspace.
- [x] Retain uncertain creation requests for explicit retry. Enforce tenant- and user-scoped replay with payload conflict checks.

### Before each merge

- [ ] `pnpm db:validate`, `format:check`, `lint`, `typecheck`, `test`, and `build` pass
- [ ] `pnpm --filter @pactly/api test:auth` passes against a disposable database
- [ ] A teammate has reviewed and approved the PR
- [ ] For the account screens, check Owner, Editor, and Viewer in the browser, at desktop and mobile widths, and confirm the demo still works

## Integration order

Deploy the creation-intent migration and API before the account forms. See [Architecture](ARCHITECTURE.md#account-contract-management).
