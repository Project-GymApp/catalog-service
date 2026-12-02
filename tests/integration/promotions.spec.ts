import { randomUUID } from 'node:crypto';
import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** User Story 5, FR-008, FR-010, FR-011, FR-013: promotions as codes, changed until they start, never deleted. */
const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString();

describe('promotions (US5)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('creates a promotion with code, requirement, discount, window and plans', async () => {
    const plan = await gym.plan();
    const res = await gym.call('POST', '/api/v1/promotions', {
      name: 'Estudiantes', code: 'estu-2026', requirement: 'Carné estudiantil vigente', discountType: 'PERCENTAGE', discountValue: 20,
      startsAt: iso(-60_000), endsAt: iso(3_600_000), planIds: [plan.planId],
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual(expect.objectContaining({
      name: 'Estudiantes', code: 'estu-2026', requirement: 'Carné estudiantil vigente', discountType: 'PERCENTAGE',
      discountValue: 20, state: 'running', planIds: [plan.planId], version: 1, endedAt: null,
    }));
  });

  it.each([
    ['a percentage over 100', { discountType: 'PERCENTAGE', discountValue: 101 }, 409],
    ['a fixed amount above a covered price', { discountType: 'FIXED', discountValue: 120000.01 }, 409],
    ['an end before the start', { startsAt: iso(7_200_000), endsAt: iso(3_600_000) }, 400],
    ['a bare date as a window', { startsAt: '2026-12-01', endsAt: '2026-12-31' }, 400],
    ['a code with spaces inside', { code: 'DIC 26' }, 400],
    ['a two-letter code', { code: 'AB' }, 400],
    ['no plan', { planIds: [] }, 400],
  ])('refuses %s', async (_n, bad, status) => {
    const plan = await gym.plan({ basePrice: 120000 });
    const res = await gym.call('POST', '/api/v1/promotions', {
      name: 'x', code: `X${randomUUID().slice(0, 6)}`, discountType: 'FIXED', discountValue: 1000,
      startsAt: iso(-60_000), endsAt: iso(3_600_000), planIds: [plan.planId], ...bad,
    });
    expect(res.status).toBe(status);
  });

  it('refuses lowering a covered plan below a fixed discount (below-promotion)', async () => {
    const plan = await gym.plan({ basePrice: 50000 });
    await gym.promotion([plan.planId], { discountType: 'FIXED', discountValue: 30000 });
    const res = await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { basePrice: 20000 }, { 'If-Match': '"1"' });
    expect([res.status, res.body.type]).toEqual([409, expect.stringMatching(/below-promotion$/)]);
    expect((await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { basePrice: 30000 }, { 'If-Match': '"1"' })).status).toBe(200);
  });

  it('changes freely while scheduled; once started only ending is allowed', async () => {
    const plan = await gym.plan();
    const later = await gym.promotion([plan.planId], { startsAt: iso(3_600_000), endsAt: iso(7_200_000) });
    expect(later.state).toBe('scheduled');
    const changed = await gym.call('PATCH', `/api/v1/promotions/${later.promotionId}`, { discountValue: 15, name: 'Cambiada' }, { 'If-Match': '"1"' });
    expect(changed.body).toEqual(expect.objectContaining({ discountValue: 15, name: 'Cambiada', version: 2 }));

    const now = await gym.promotion([plan.planId]);
    const refused = await gym.call('PATCH', `/api/v1/promotions/${now.promotionId}`, { discountValue: 50 }, { 'If-Match': '"1"' });
    expect([refused.status, refused.body.type]).toEqual([409, expect.stringMatching(/already-started$/)]);

    const ended = await gym.call('POST', `/api/v1/promotions/${now.promotionId}/end`, undefined, { 'If-Match': '"1"' });
    expect(ended.body).toEqual(expect.objectContaining({ state: 'finished', endedAt: expect.any(String) }));
    expect((await gym.call('POST', `/api/v1/promotions/${now.promotionId}/end`, undefined, { 'If-Match': '"2"' })).status).toBe(409);
    expect(await asOwner('SELECT count(*)::int AS n FROM promotions WHERE id = $1', [now.promotionId])).toEqual([{ n: 1 }]);
  });

  it("lists a plan's scheduled and running promotions with code and requirement, not finished ones", async () => {
    const plan = await gym.plan();
    const running = await gym.promotion([plan.planId], { requirement: 'Ninguno' });
    const scheduled = await gym.promotion([plan.planId], { startsAt: iso(3_600_000), endsAt: iso(7_200_000) });
    const finished = await gym.promotion([plan.planId]);
    await gym.call('POST', `/api/v1/promotions/${finished.promotionId}/end`, undefined, { 'If-Match': '"1"' });

    const res = await gym.call('GET', `/api/v1/plans/${plan.planId}/promotions`);
    expect(res.body.items.map((p: { promotionId: string }) => p.promotionId).sort()).toEqual([running.promotionId, scheduled.promotionId].sort());
    expect(res.body.items.find((p: { promotionId: string }) => p.promotionId === running.promotionId)).toEqual(
      expect.objectContaining({ code: running.code, requirement: 'Ninguno', state: 'running' }));

    expect((await gym.call('GET', `/api/v1/promotions?state=finished&planId=${plan.planId}`)).body.items.map((p: { promotionId: string }) => p.promotionId))
      .toEqual([finished.promotionId]);
  });

  it('requires promotions.read and promotions.write', async () => {
    const plansOnly = await Gym.open(service, ['plans.read', 'plans.write']);
    expect((await plansOnly.call('GET', '/api/v1/promotions')).status).toBe(403);
  });
});
