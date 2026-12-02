import { randomUUID } from 'node:crypto';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/**
 * User Story 3, FR-017, SC-005: as gym A, every route against gym B's plans,
 * promotions and branches answers exactly as for identifiers that never existed.
 */
describe('cross-tenant (US3)', () => {
  let service: RunningService;
  let a: Gym;
  let b: Gym;
  let planB: { planId: string; branchIds: string[] };
  let promoB: { promotionId: string; code: string };

  beforeAll(async () => {
    service = await RunningService.start();
    a = await Gym.open(service);
    b = await Gym.open(service);
    planB = await b.plan();
    promoB = await b.promotion([planB.planId]);
  });

  afterAll(() => service.stop());

  const same = async (theirs: () => Promise<{ status: number; body: unknown }>, unknown: () => Promise<{ status: number; body: unknown }>) => {
    const [x, y] = await Promise.all([theirs(), unknown()]);
    const strip = (r: { status: number; body: unknown }) => ({ status: r.status, body: JSON.stringify(r.body).replace(/"traceId":"[^"]+"/, '') });
    expect(strip(x)).toEqual(strip(y));
    return x;
  };

  it('staff routes on gym B\'s plan read as unknown', async () => {
    const id = () => randomUUID();
    for (const [method, path, body] of [
      ['GET', (p: string) => `/api/v1/plans/${p}`, undefined],
      ['PATCH', (p: string) => `/api/v1/plans/${p}`, { name: 'x' }],
      ['POST', (p: string) => `/api/v1/plans/${p}/archive`, undefined],
      ['POST', (p: string) => `/api/v1/plans/${p}/reactivate`, undefined],
      ['GET', (p: string) => `/api/v1/plans/${p}/promotions`, undefined],
    ] as const) {
      const r = await same(
        () => a.call(method, path(planB.planId), body, { 'If-Match': '"1"' }),
        () => a.call(method, path(id()), body, { 'If-Match': '"1"' }),
      );
      expect(r.status).toBe(404);
    }
  });

  it("staff routes on gym B's promotion read as unknown", async () => {
    for (const [method, path, body] of [
      ['GET', (p: string) => `/api/v1/promotions/${p}`, undefined],
      ['PATCH', (p: string) => `/api/v1/promotions/${p}`, { name: 'x' }],
      ['POST', (p: string) => `/api/v1/promotions/${p}/end`, undefined],
    ] as const) {
      const r = await same(
        () => a.call(method, path(promoB.promotionId), body, { 'If-Match': '"1"' }),
        () => a.call(method, path(randomUUID()), body, { 'If-Match': '"1"' }),
      );
      expect(r.status).toBe(404);
    }
  });

  it("lists never include gym B's plans or promotions", async () => {
    expect((await a.call('GET', '/api/v1/plans')).body.items).toEqual([]);
    expect((await a.call('GET', `/api/v1/plans?branchId=${planB.branchIds[0]}`)).body.items).toEqual([]);
    expect((await a.call('GET', '/api/v1/promotions')).body.items).toEqual([]);
  });

  it("a promotion cannot cover gym B's plan", async () => {
    const res = await a.call('POST', '/api/v1/promotions', {
      name: 'x', code: 'XGYM', discountType: 'PERCENTAGE', discountValue: 5,
      startsAt: new Date(Date.now() + 60_000).toISOString(), endsAt: new Date(Date.now() + 120_000).toISOString(), planIds: [planB.planId],
    });
    expect(res.status).toBe(422);
  });

  it("C8 and C9 naming gym B's plan, branch or code under gym A read as unknown", async () => {
    const r = await same(() => a.terms(planB.planId, { branchId: planB.branchIds[0] }), () => a.terms(randomUUID(), { branchId: planB.branchIds[0] }));
    expect(r.status).toBe(404);
    expect((await a.branchPlans(planB.branchIds[0])).body.items).toEqual([]);
    const own = await a.plan();
    const code = await a.terms(own.planId, { branchId: own.branchIds[0], code: promoB.code });
    expect(code.status).toBe(422);
  });
});
