# Contracts CRUD: implementation plan

Status: PR 1 and PR 2 are implemented and awaiting review, 24 December 2026.

## Goal

Members of an account workspace can create, list, view, edit, and delete contracts stored in PostgreSQL. Today `/contracts` works only in demo mode. Account mode shows "Contract library is unavailable".

## Scope

**Included:** contract details, tags, status changes with history, search, filters, sorting, pagination, role checks, tenant isolation, and the account-mode screens.

**Later work:** PDF upload and pasted text (`contract_documents` and RustFS), AI features, templates, dashboard figures, the scheduled expiry job, and the seed script. The seed script is a course requirement and can start once PR 2 lands.

## Demo behavior to carry over

| Demo behavior                                                 | Account mode in this plan                                        |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| Viewers read, Editors create and edit, Owners also delete     | Same, enforced by the API                                        |
| Title and counterparty required, expiry not before effective  | Same, checked in Zod and PostgreSQL                              |
| Any status can change to any other, and each change is logged | Same, written in one transaction                                 |
| Active with a past expiry date is saved as Expired by System  | Same on every write                                              |
| Search on title and counterparty, any selected tag matches    | Same, run in SQL                                                 |
| Sort by title, expiry date, or updated, 8 rows per page       | Same, with empty expiry dates last                               |
| "Expiring soon" means Active and due within 30 days           | Same, sent as `status=active` plus an expiry range               |
| A stale edit is rejected                                      | Same, using a `version` number                                   |
| Document, processing state, and AI panels                     | Hidden until documents are supported                             |
| Value is free text                                            | Changed to a decimal amount, with a currency when a value is set |

## Decisions to confirm with the team

Each has a recommended default, and the checklist assumes it.

1. **Details first, documents next.** Saves work without a PDF or pasted text in this slice.
2. **Add an integer `version` column.** `ARCHITECTURE.md` asks for stale-write checks. The ERD has only `updated_at`, so the ERD needs this column added.
3. **Make `title` and `counterparty` required in the database.** The ERD allows empty values during document processing. Relax this when that feature arrives.
4. **Soft delete, Owner only.** Set `deleted_at`. There is no restore screen in this slice.
5. **Tags ignore case.** "Services" and "services" are one tag, and the first spelling is kept.
6. **Expiry is applied on save only.** Until the scheduled job exists, an Active contract that passes its date still reads Active. Dates use UTC.

## Data model

Migration `contracts`, following the ERD. Its timestamp must sort after `20261223100000`.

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

| Method and path                 | Roles         | Success                                    |
| ------------------------------- | ------------- | ------------------------------------------ |
| `GET /contracts`                | Any member    | `200 { contracts, total, page, pageSize }` |
| `POST /contracts`               | Owner, Editor | `201 { contract }`                         |
| `GET /contracts/:contractId`    | Any member    | `200 { contract }` with status history     |
| `PATCH /contracts/:contractId`  | Owner, Editor | `200 { contract }`                         |
| `DELETE /contracts/:contractId` | Owner         | `204`                                      |
| `GET /tags`                     | Any member    | `200 { tags }` for the filter menu         |

- **List query:** `search`, `status`, `tag` (repeatable), `expiryFrom`, `expiryTo`, `sort`, `direction`, `page`, `pageSize` (default 8, maximum 100).
- **Create body:** `title`, `counterparty`, `status`, `effectiveDate`, `expiryDate`, `value`, `currency`, `paymentTerms`, `renewalTerms`, `notes`, `tags`.
- **Update body:** any of those fields plus the required `version`. `null` clears an optional field.
- **Formats:** dates are `YYYY-MM-DD`. Money is a decimal string, which avoids rounding in JavaScript.
- **Errors:** `400` invalid input, `401` signed out, `403` wrong role, `404` missing, deleted, or in another tenant, `409` with code `contract_version_conflict` for a stale edit.

### Write rules

Every write runs in one transaction:

1. Lock the organization row with `FOR SHARE`. Contract writes can run together, while role changes, which take `FOR UPDATE`, must wait.
2. Recheck the actor's membership and role.
3. For updates, match on tenant, ID, `deleted_at IS NULL`, and `version`, then increment `version`. When nothing matches, return `404` if the contract is gone and `409` otherwise.
4. Validate date order and value/currency against the merged record, because a PATCH may send only one of the pair.
5. Save tags and append a history row when the status changed. System expiry has no `changed_by`.

## Checklist

### PR 1: schema and shared types (`feat/contracts-schema`)

- [ ] Agree on the six decisions above with the team. PR 1 uses the recommended defaults
- [x] Add the enum and four models to `packages/database/prisma/schema.prisma`
- [x] Generate the migration, add the hand-written SQL, and review it
- [x] Apply it to a fresh database and to one with existing organizations
- [x] Add request, response, query, and params schemas to `packages/contracts/src/index.ts`, reusing `persistedText`
- [x] Add `contract_version_conflict` to the API error codes
- [x] Unit test the schemas: dates, money, value/currency pair, NUL characters, unknown fields, empty PATCH
- [x] Update `docs/Pactly_ERD.dbml` with `version` and the required fields

### PR 2: API (`feat/contracts-api`)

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

### PR 3: web (`feat/contracts-web`)

- [x] Add contract and tag read methods to `apps/web/lib/api-client.ts`
- [ ] Add the create, update, and delete methods
- [x] Add a mapper between API values and display labels (`active` to `Active`)
- [x] Move the list markup into `ContractLibraryView`, which receives rows, total, and tags as props. The demo keeps using `filterContracts`
- [x] Add `AccountContracts` for the list, modeled on `AccountMembers`, with loading, empty, and error states
- [x] Delay search requests while typing. The API allows 120 requests per minute
- [ ] Add an account contract form that reuses `ContractMetadataFields`, without the document step
- [x] Add an account detail view with the overview, tags, and notes, opened at `/contracts/<id>`
- [ ] Add the remaining detail tabs, starting with history
- [ ] On `409`, keep the user's entries and offer to load the latest version
- [x] Handle `/contracts/<id>` in `server-workspace.tsx`, since account mode does not render the route's page
- [x] Replace the `Contracts` list placeholder in `server-workspace.tsx`
- [ ] Reset the screen when the workspace changes, and hide actions the role cannot use
- [ ] Add web tests for the mapper, API client, and query translation
- [ ] Update `docs/PRODUCT_WORKFLOWS.md` and the smoke checks in `docs/UI_COMPONENTS.md`

### Before each merge

- [ ] `pnpm db:validate`, `format:check`, `lint`, `typecheck`, `test`, and `build` pass
- [ ] `pnpm --filter @pactly/api test:auth` passes against a disposable database
- [ ] A teammate has reviewed and approved the PR
- [ ] For PR 3, check Owner, Editor, and Viewer in the browser, at desktop and mobile widths, and confirm the demo still works

## Order of work

PR 1 comes first. Once its shared schemas are agreed, PR 2 and PR 3 can proceed in parallel, with PR 3 merging last. Delete this file when PR 3 lands, since the lasting details will be in `ARCHITECTURE.md`.

## Main risks

- **Tenant leaks.** Covered by the shared filter, composite foreign keys, and the cross-tenant tests.
- **Breaking the demo.** `ContractsPage` and `ContractMetadataFields` are shared, so run the existing web tests after each refactor.
- **Duplicate creates.** A retry after a timeout can add a second contract. This slice disables the button while saving and refreshes the list after an uncertain result. Add a `requestId`, as organizations have, if it becomes a problem.
