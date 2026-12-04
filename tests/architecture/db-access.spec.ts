import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Isolation-pattern piece 3 under TypeORM (research R-702, R-705): outside
 * src/database/ nothing can reach the database except through the
 * EntityManager that TenantTransaction hands to a unit of work.
 */
const SRC = join(__dirname, '..', '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const all = files(SRC).map((p) => ({ path: relative(SRC, p).split(sep).join('/'), text: readFileSync(p, 'utf8') }));
const outside = all.filter((f) => !f.path.startsWith('database/'));
const named = (re: RegExp, set = outside) => set.filter((f) => re.test(f.text)).map((f) => f.path).sort();

/** Files still on the pg pool; empties at T016, then this list goes. */
const LEGACY_POOL: string[] = [
  'health/database-health.indicator.ts',
  'messaging/outbox.service.ts',
  'messaging/relay.service.ts',
  'plans/plans.service.ts',
  'promotions/promotion.scheduler.ts',
  'promotions/promotions.service.ts',
  'purchasable/purchasable.controller.ts',
];

/** Files allowed to write SQL by hand, each call commented with why (R-705). */
const RAW_SQL: string[] = [
  'health/database-health.indicator.ts',
  'messaging/outbox.service.ts',
  'messaging/relay.service.ts',
  'plans/plans.service.ts',
  'promotions/promotion.scheduler.ts',
  'promotions/promotions.service.ts',
  'purchasable/purchasable.controller.ts',
];

describe('architecture: database access', () => {
  it('found the source tree', () => {
    expect(outside.length).toBeGreaterThan(10);
  });

  it('never imports the driver or the ORM integration module', () => {
    expect(named(/from ['"]pg['"]|require\(['"]pg['"]\)/)).toEqual([]);
    expect(named(/@nestjs\/typeorm/, all)).toEqual([]);
  });

  it('never obtains a data source, query runner or injected repository', () => {
    expect(named(/\b(DataSource|QueryRunner|createQueryRunner|InjectRepository|InjectDataSource|InjectEntityManager)\b/)).toEqual([]);
  });

  it('takes repositories only from the unit of work it was given', () => {
    expect(named(/(?<!\bem)\.(getRepository|createQueryBuilder)\(/)).toEqual([]);
  });

  it('writes SQL by hand only where allowed', () => {
    expect(named(/\.query(<[^>]*>)?\(/)).toEqual(RAW_SQL);
  });

  it('opens a transaction without a tenant only in the relay, the scheduler and readiness', () => {
    expect(named(/\.system\(/)).toEqual([]);
  });

  it('reaches the pg pool only from files not yet moved to TenantTransaction', () => {
    expect(named(/database\/db['"]/)).toEqual(LEGACY_POOL);
  });

  it('builds the data source only in the database module and the migration runner', () => {
    expect(named(/new DataSource\(/, all)).toEqual(['database/database.module.ts', 'database/migrate.ts']);
  });
});
