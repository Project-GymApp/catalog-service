import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Every event this service publishes is one Audit (006) already records, with
 * the payload fields Audit reads. Read from Audit's own repository - a missing
 * repository fails, never skips.
 */
const AUDIT = process.env.AUDIT_REPO ?? resolve(__dirname, '..', '..', '..', 'audit-service');
const PUBLISHED: Record<string, string[]> = {
  'catalog.plan.created': ['planId', 'name'],
  'catalog.plan.updated': ['planId', 'changedFields'],
  'catalog.plan.archived': ['planId'],
  'catalog.plan.reactivated': ['planId'],
  'catalog.promotion.started': ['promotionId', 'name'],
  'catalog.promotion.ended': ['promotionId'],
};

describe('Audit records every Catalog event', () => {
  const file = join(AUDIT, 'src', 'recording', 'catalogue.ts');

  it('finds Audit\'s catalogue', () => {
    expect(existsSync(file)).toBe(true);
  });

  it.each(Object.entries(PUBLISHED))('%s is catalogued, reading only fields this service sends', (type, sent) => {
    const source = readFileSync(file, 'utf8');
    const line = source.split('\n').find((l) => l.includes(`'${type}'`));
    expect(line).toBeDefined();
    const read = [...line!.matchAll(/'([a-zA-Z]+Id)'|\{([a-zA-Z]+)\}/g)].map((m) => m[1] ?? m[2]);
    for (const field of read) expect(sent).toContain(field);
  });
});
