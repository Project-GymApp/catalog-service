# Virtue Catalog Service

What each gym sells: plans with a duration and a price, offered at branches, and promotions reached by
a coupon code. Owners manage them through a staff API; Membership & Billing buys from them through C8
(one plan's complete terms, with the promotion a code gives) and C9 (what a branch sells).

Specification: `specs/007-catalog-service` in the Virtue SaaS repository (`spec.md`, `plan.md`,
`research.md` R-301-R-314, `data-model.md`, `contracts/`, `quickstart.md`).

## Architecture

NestJS 11 on Node 24 · PostgreSQL through TypeORM 1.1 (own `DataSource`, no `@nestjs/typeorm`) · RabbitMQ through `amqplib` · Organization through `@nestjs/axios` · `jose` ·
`@nestjs/config`, `class-validator`, `@nestjs/terminus`, `prom-client`.

| Port | Surface |
|---|---|
| `8086` | `/api/v1/plans`, `/api/v1/promotions` (staff sessions, four permissions) · `/internal/v1/plans/{id}/purchasable-terms` (C8), `/internal/v1/branches/{id}/plans` (C9) - C21 service tokens · `/public/v1/gyms/{slug}/plans` (017, no session, limited per source) and the same list as `/api/v1/page-plans` for any session of the gym |
| `8186` | `/health/live`, `/health/ready` (own database; no promotion start or end overdue), `/metrics` |

```text
src/
  plans/          plans and offerings; price floor against fixed discounts
  promotions/     promotions as codes; promotion.scheduler announcing starts and ends
  purchasable/    C8 and C9
  page-plans/     the plans a gym shows on its page (017)
  clients/        Organization's C5, forwarding the staff session; its answer validated (dto/)
  common/         guards (staff sessions, @RequiresPermission, C21 service tokens), filters, pipes,
                  validators, parseAs, request interfaces
  messaging/      outbox writer, relay, broker (exchange virtue.catalog); outbox entity
  database/       DataSource, TenantTransaction, naming strategy, migrations (sql/ carries the SQL)
  security/  health/  observability/  config/
```

Each feature folder follows the template of Virtue SaaS `specs/011-nestjs-refactor/contracts/service-template.md`:
one building block per file, DTOs in `dto/`, entities in `entities/`, exported types in
`interfaces/`. `tests/architecture/structure.spec.ts` holds it.

### Persistence

Every unit of work runs through `TenantTransaction`: `run(tenantId, em => ...)` opens a transaction
whose first statement fixes the gym (`set_config('virtue.tenant_id', ..., true)`), so row-level
security sees exactly one gym; `system(em => ...)` fixes none and is used only by the relay, the
scheduler and readiness. Repositories and query builders come only from that `em`; nothing injects a
repository or touches `DataSource` outside `src/database/` (`tests/architecture/db-access.spec.ts`).
Writes are explicit `insert`/`update`, never `save()`. Hand-written SQL remains in two places:
readiness's overdue check and the per-code advisory lock in promotions.

The data source starts in the background: the service answers `/health/live` with its database down and
turns ready when it comes up, retrying from 1 s to 30 s.

`pnpm migrate` runs the TypeORM migrations in `src/database/migrations/` as the owner, each carrying
its SQL file from `sql/` unchanged; history is TypeORM's `migrations` table.

## What this service must never have

1. **A DELETE** - in a grant, a statement or a route. Plans are archived, promotions ended,
   associations switched off. `tests/isolation/isolation.spec.ts`, `tests/architecture/`.
2. **A copy of a sale.** Nothing here records what was sold; C8 hands out a snapshot and forgets it.
3. **Two promotions sharing a code in overlapping windows** - refused by an exclusion constraint, not
   code; writes of one code take an advisory lock first so concurrent ones queue instead of
   deadlocking. `tests/integration/codes.spec.ts` races five creates.
4. **An invalid code answered as "no promotion".** C8 refuses it, one way for every reason.

## Reasons the code does not show

The code carries no comments (constitution, Principle X). What a change here could break without noticing:

- **`If-Match` is required on changes.** A read returns the row's version as an `ETag`; a change without it is `428`, so nobody overwrites a change they have not seen.
- **Service tokens fail closed.** One token is cached per audience and renewed a minute early; concurrent callers share one request. With Auth down the cached token is used until it expires, then outbound calls answer `503`.
- **Logs keep an allowlist of fields.** Anything not on the list is dropped, and the logger is given identifiers, never an event. A failed health check or a wrong setting is reported without its value: a driver error can name hosts and roles.
- **A code that does not apply gets one answer whatever the reason,** so nobody learns why.
- **`promotion_schedule` has no row-level policy** because the scheduler reads it across gyms; it holds identifiers and times only.

## Local development

```bash
pnpm install
docker compose up -d          # PostgreSQL on 5437, RabbitMQ on 5672
cp .env.example .env
pnpm migrate
pnpm start:dev
```

With the other services: Virtue SaaS `platform/README.md`. The four permissions (`plans.read`,
`plans.write`, `promotions.read`, `promotions.write`) come from Auth's migration 007.

### Tests

```bash
TEST_DB_URL=postgres://catalog_owner:owner_password@127.0.0.1:55439/catalog \
TEST_AMQP_URL=amqp://virtue:virtue@127.0.0.1:5672/catalog-test pnpm test
```

Use `127.0.0.1`, not `localhost` (IPv6 on Windows). A broker vhost is enough; never the default
one, which the running platform consumes. Virtue SaaS `platform/README.md` creates `catalog-test`. The Audit-compatibility
test reads `AUDIT_REPO` (default sibling); a missing repository fails it.

## Bounds

| Bound | Value |
|---|---|
| C8 | under 1 s |
| Promotion start/end announced | within one scheduler interval (`SCHEDULER_INTERVAL_MS`, 60 s) |
| Organization (C5) | 2 s, one attempt; no answer refuses the change |
| Reads of a gym's page | `PUBLIC_READS_PER_SOURCE_HOUR` per address, 600; counted in memory, per instance |
| Codes | 3-30 letters, digits, hyphens; case and surrounding spaces ignored |

Operations: [`docs/operations.md`](docs/operations.md). Security notes: [`SECURITY.md`](SECURITY.md).
