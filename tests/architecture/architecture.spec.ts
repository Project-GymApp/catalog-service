import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Constitution VII as code: no DELETE anywhere in this service (research
 * R-302). Isolation-pattern piece 3 is db-access.spec.ts.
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

  it('reaches other services only through src/clients, over HttpService (011 R-711)', () => {
    expect(sources.filter(({ text }) => /\bfetch\(/.test(text)).map((s) => s.path)).toEqual([]);
    expect(sources.filter(({ path, text }) => !path.startsWith('clients/') && /@nestjs\/axios|from 'axios'/.test(text)).map((s) => s.path)).toEqual([]);
  });
});
