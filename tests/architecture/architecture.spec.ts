import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Constitution VII as code: no DELETE anywhere in this service (research
 * R-302). And isolation-pattern piece 3: clients only through withTenant() or
 * asSystem(), and asSystem() only where no single gym applies.
 */
const SRC = join(__dirname, '..', '..', 'src');
const MIGRATIONS = join(__dirname, '..', '..', 'src', 'database', 'migrations', 'sql');

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(f) ? [p] : [];
  });
}

const sources = files(SRC, /\.ts$/).map((p) => ({ path: relative(SRC, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') }));

describe('architecture', () => {
  it('has no DELETE, TRUNCATE or DROP in source or migrations', () => {
    const all = [...sources, ...files(MIGRATIONS, /\.sql$/).map((p) => ({ path: p, text: readFileSync(p, 'utf8') }))];
    const offenders = all.filter(({ text }) => /\b(DELETE\s+FROM|TRUNCATE\s|DROP\s+TABLE|GRANT[^;]*\bDELETE\b)/i.test(text));
    expect(offenders.map((o) => o.path)).toEqual([]);
  });

  it('serves no DELETE route', () => {
    expect(sources.filter(({ text }) => /@(Delete|All)\(/.test(text)).map((s) => s.path)).toEqual([]);
  });

  it('uses asSystem only in the relay, the scheduler and readiness', () => {
    const users = sources.filter(({ path, text }) => path !== 'database/db.ts' && /\basSystem\(/.test(text)).map((s) => s.path).sort();
    expect(users).toEqual(['health/database-health.indicator.ts', 'messaging/relay.service.ts', 'promotions/promotion.scheduler.ts']);
  });

  it('opens and closes the pool only in the database module', () => {
    const users = sources.filter(({ path, text }) => path !== 'database/db.ts' && /\b(openDatabase|closeDatabase)\(/.test(text)).map((s) => s.path);
    expect(users).toEqual(['database/database.module.ts']);
  });
});
