# Pactly contributor guide

This is a Pactly-specific adaptation of the instructor's starter conventions, not a copy of its NestJS implementation. See docs/ARCHITECTURE.md and docs/Pactly_ERD.dbml before making changes.

- Keep work in focused feature PRs. Review generated migrations and do not apply destructive changes to shared databases without review.
- Next.js screens are the existing prototype; preserve design and routes, replace demo state feature by feature. Never treat simulated identity, roles or AI outputs as real.
- Use the existing shadcn Base UI configuration (`apps/web/components.json`). Import reusable primitives from `@/components/ui`; keep domain wrappers, feature state and API calls outside this directory. Preserve Pactly tokens, native file inputs, explicit button types, accessible labels and responsive table layouts. Do not add a second headless UI library just for equivalent controls.
- Use Express routes/controllers/services/repositories per feature. Validate input and shared responses with Zod in packages/contracts. Do not access Prisma directly from controllers.
- Authenticate before tenant resolution. Verify membership and an undeleted organization server-side; centralize tenant-scoped queries and authorize per membership. Never trust an organization or role supplied by a browser. Filter deleted parents in direct child reads, storage access, worker jobs and retrieval.
- Use the database package for Prisma and generate migrations through Prisma CLI. The logical ERD is larger than the initial implemented schema.
- Domain BullMQ jobs must include a validated tenant context, have bounded retries and idempotency, and recheck resource access/deletion before processing. The ping worker is local infrastructure only.
- Keep secrets out of source and logs; use local .env files and update examples when adding settings. Never upload real contracts to the demo.
- Run lint, typecheck, test and build before submitting. Add unit, auth and cross-tenant integration tests with the relevant features. Do not claim checks passed unless executed.
