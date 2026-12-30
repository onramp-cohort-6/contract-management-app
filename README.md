# Pactly

Onramp Cohort 6, Group 5

## Team

- Adham Batlouni
- Dima Kammoun
- Hasan Farhat

Pactly supports account-based organization management, invitations and a template library. Users can create, edit and delete contracts, write versioned rich-text agreements and review status history. The separate browser-local demo includes documents, templates and simulated analysis. The Express API also provides health checks and local queue and object storage tooling.

## Stack

Node.js 24, Express 5, TypeScript, Next.js 16, React 19, React Hook Form, TanStack Query, Tailwind 4, shadcn/ui, Prisma 7, PostgreSQL 18 + pgvector, Redis/BullMQ, Mailpit, RustFS, Zod, pnpm and Turborepo. The Express API adapts the bootcamp starter. See [architecture](docs/ARCHITECTURE.md) and [ERD](docs/Pactly_ERD.dbml).

## Local setup

Use Node.js 24 (see `.nvmrc`), pnpm 12.3.4 (the `packageManager` in `package.json`), and a running Docker engine with the Compose plugin. From the repository root, check your versions and install dependencies. Use `npm install --global pnpm@12.3.4` if you need to install pnpm.

```sh
node -v
pnpm -v
pnpm install --frozen-lockfile
pnpm services:init
pnpm db:validate
pnpm db:deploy
pnpm storage:init
pnpm dev
```

`services:init` runs `setup:env` before starting Compose. The setup script creates the local environment files from the examples, generates unique RustFS credentials, and keeps existing files. In Windows PowerShell, use `pnpm.cmd` if the PowerShell execution policy blocks the pnpm shim.

| Service     | Local address                                 |
| ----------- | --------------------------------------------- |
| Web app     | http://localhost:4000                         |
| Express API | http://localhost:4001/health and /ready       |
| PostgreSQL  | 127.0.0.1:15433                               |
| Redis       | 127.0.0.1:6380                                |
| Mailpit     | http://localhost:8025, SMTP on 127.0.0.1:1025 |
| RustFS S3   | http://127.0.0.1:19000                        |

The API listens on loopback. `/health` reports process liveness and `/ready` checks PostgreSQL and Redis connectivity. Schema state is tracked separately by Prisma.

Open the web app and choose **Create an account**. Read the verification code in Mailpit, then enter it with your name, organization, and chosen password. Sign in after registration. If your setup predates the web environment file, run `pnpm setup:env` again. It creates the missing file and preserves existing configuration. See [API sessions](docs/ARCHITECTURE.md#api-sessions) for setup and integration tests.

Run `pnpm db:deploy` when setting up a fresh Pactly database. Use `pnpm db:migrate --name <change>` only when developing a new schema change. Stop local services with `pnpm services:stop` to preserve their volumes.

For frontend-only work, run `pnpm dev:web` and open the [demo workspace](http://localhost:4000/dashboard?mode=demo). The demo opens with the seeded Northstar owner and runs without the API. After signing out, use a current demo member's email and a sample password of at least six characters. The [product workflows](docs/PRODUCT_WORKFLOWS.md) list sample accounts and the main flows.

### Environment files

| Local file               | Example                                            | Settings                                                                                                |
| ------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `.env`                   | [root example](.env.example)                       | `RUSTFS_HOST_PORT`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| `apps/api/.env`          | [API example](apps/api/.env.example)               | `NODE_ENV`, `API_PORT`, `DATABASE_URL`, `REDIS_URL`, `AUTH_WEB_ORIGIN`, `AUTH_JWT_SECRET`               |
| `apps/web/.env`          | [Web example](apps/web/.env.example)               | `NEXT_PUBLIC_API_URL`                                                                                   |
| `packages/database/.env` | [database example](packages/database/.env.example) | `DATABASE_URL` for Prisma commands                                                                      |

Keep local files and credentials out of Git. The PostgreSQL username and password in the examples are public development defaults for the loopback Compose service. For a PostgreSQL port conflict, keep the Compose host port and both `DATABASE_URL` settings aligned.

### Demo session rollback

Workspace access comes from saved memberships. Role previews live in memory. Older versions may still trust cached session grants or let a pending invitation change an existing member's role. Rolling back the code leaves saved demo changes in place. Use a separate browser session for older versions. To reuse the same tab, preserve any demo records you need, then discard that tab's session data before loading the older version.

### Demo PDF retention

Use sample PDFs only. Contract and template records and simulated roles belong to the current tab's demo session. PDFs are stored in IndexedDB, which is shared across tabs on the same origin. Replacing or deleting a record leaves its PDF in browser storage because another tab may still reference it.

The demo can clear a template staging entry when an upload fails and IndexedDB confirms that no PDF was written for that key. PDFs and staging entries from interrupted saves or failed record writes can still accumulate. All workspace records in a tab share the sessionStorage quota, so large template text can still block unrelated contract saves. Storage capacity and cross-workspace isolation are deferred to the backend, where PostgreSQL will store records and RustFS will store PDFs.

## Background worker

Run `pnpm worker:dev` in a second terminal, next to `pnpm dev`, to [extract text from template PDFs](docs/ARCHITECTURE.md#pdf-text-extraction). It needs PostgreSQL, Redis and RustFS with its bucket. Without it, uploaded template PDFs stay pending and contract PDFs that were never saved are not cleaned up. In production, run `pnpm --filter @pactly/api worker:start` after building.

To check the queue locally, run `pnpm queue:smoke` while the worker is running. The producer submits a ping job and waits for a response. If it times out, it attempts to remove its own job. BullMQ retains locked jobs for the worker to finish. Stop the worker with Ctrl+C.

## Local object storage

`pnpm setup:env` creates the root `.env` with unique RustFS credentials and preserves existing environment files. The root `.env` supplies both Docker Compose and the local storage client. For a port conflict, update `RUSTFS_HOST_PORT` and `S3_ENDPOINT` together. The S3 port binds to loopback, the admin console is disabled, and objects persist in the `rustfs_data` volume.

```sh
docker compose up -d --wait rustfs
pnpm storage:init
pnpm storage:smoke
```

Initialization checks that the bucket exists or creates it if needed. It leaves existing access settings in place. The local smoke test also checks upload, byte-identical download, denial of anonymous reads of the test object, organization key separation, and deletion.

The API storage module uses `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. Explicit process settings take precedence over local files. For production, provision the bucket through infrastructure, block public access, and grant the application only the bucket and object permissions it needs. Verify effective bucket and object policies with the deployed credentials before storing documents. Supply configuration and credentials through the deployment environment. The client requires HTTPS for endpoints outside loopback.

## Quality gates

```sh
pnpm db:validate
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Use `pnpm format` for Prettier-supported files and `pnpm --filter @pactly/database exec prisma format` for the Prisma schema. CI installs the frozen lockfile, checks Prettier formatting, validates the Prisma schema, and starts RustFS with generated credentials for the storage smoke test. Builds and schema validation run without a database connection. The web build uses the bundled Inter font under the SIL Open Font License.

## Structure

```
apps/web/             Account and demo workspaces, routes, feature modules and shared UI
apps/api/             Express API + background worker entry point
packages/database/    Prisma schema, client factory, migration config
packages/contracts/   Shared Zod API schemas and types
infra/                Local PostgreSQL vector initialization
docs/                 Logical ERD, architecture, product workflows and frontend conventions
.github/workflows/    CI
```

See [frontend conventions and smoke checks](docs/UI_COMPONENTS.md) and the [backend integration checklist](docs/ARCHITECTURE.md#backend-integration-checklist).
