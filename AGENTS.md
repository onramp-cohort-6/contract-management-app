# Pactly contributor guide

Read the [architecture](docs/ARCHITECTURE.md), [logical ERD](docs/Pactly_ERD.dbml), and [frontend conventions](docs/UI_COMPONENTS.md) before changing their respective areas.

- Keep PRs focused. Review generated migrations and preserve applied migration files and shared development data.
- Keep reusable shadcn Base UI primitives in `apps/web/components/ui`. Place route-specific state and forms in the owning feature. Preserve Pactly tokens, responsive layouts, accessible labels, and native PDF inputs.
- Keep sample data and simulated identities, roles, invitations, and AI outputs in the demo. Account workspaces use API identity and memberships.
- For new API features, validate request and response boundaries with shared Zod schemas. Keep Prisma access behind the service/repository boundary.
- When implementing backend authorization, authenticate before resolving the tenant. Verify active memberships and scope database queries, object access, background jobs, and retrieval to that tenant.
- Give domain jobs bounded retries and idempotent writes. Recheck resource access and deletion before work. The existing ping queue is for local verification.
- Keep credentials out of source and logs. Update environment examples when settings change.
- Run the [quality gates](README.md#quality-gates) and focused regression tests before handing off a PR.
