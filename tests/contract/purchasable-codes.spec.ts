import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** User Story 5, FR-012, FR-014, SC-009: C8 with a code - several on one plan, one per sale, invalid refused one way. */
const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

describe('C8 with a code (US5)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('two codes running on one plan each give their own promotion, matched ignoring case and spaces', async () => {
    const plan = await gym.plan();
    const branchId = plan.branchIds[0];
    await gym.promotion([plan.planId], { name: 'Diciembre', code: 'DICIEMBRE', discountType: 'PERCENTAGE', discountValue: 10 });
    await gym.promotion([plan.planId], { name: 'Estudiantes', code: 'ESTUDIANTES', requirement: 'Carné', discountType: 'FIXED', discountValue: 20000 });

    const dic = await gym.terms(plan.planId, { branchId, code: ' diciembre' });
    expect(dic.body.promotion).toEqual(expect.objectContaining({ name: 'Diciembre', code: 'DICIEMBRE', discountType: 'PERCENTAGE', discountValue: 10, requirement: null }));
    const est = await gym.terms(plan.planId, { branchId, code: 'Estudiantes' });
    expect(est.body.promotion).toEqual(expect.objectContaining({ name: 'Estudiantes', requirement: 'Carné', discountType: 'FIXED', discountValue: 20000 }));
  });

  it('every kind of invalid code is refused with one identical answer', async () => {
    const plan = await gym.plan();
    const other = await gym.plan();
    const branchId = plan.branchIds[0];
    await gym.promotion([plan.planId], { code: 'FUTURA', startsAt: at(1), endsAt: at(2) });
    await gym.promotion([plan.planId], { code: 'PASADA', startsAt: at(-3), endsAt: at(-2) });
    const ended = await gym.promotion([plan.planId], { code: 'CORTADA' });
    await gym.call('POST', `/api/v1/promotions/${ended.promotionId}/end`, undefined, { 'If-Match': '"1"' });
    await gym.promotion([other.planId], { code: 'OTRO-PLAN' });

    const bodies = [];
    for (const code of ['NOEXISTE', 'FUTURA', 'PASADA', 'CORTADA', 'OTRO-PLAN']) {
      const r = await gym.terms(plan.planId, { branchId, code });
      expect(r.status).toBe(422);
      bodies.push(JSON.stringify({ ...r.body, traceId: undefined }));
    }
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0]).type).toMatch(/invalid-code$/);
  });

  it('evaluates a code at the instant asked for', async () => {
    const plan = await gym.plan();
    await gym.promotion([plan.planId], { code: 'MANANA', startsAt: at(24), endsAt: at(48) });
    expect((await gym.terms(plan.planId, { branchId: plan.branchIds[0], code: 'MANANA' })).status).toBe(422);
    const tomorrow = await gym.terms(plan.planId, { branchId: plan.branchIds[0], code: 'MANANA', at: at(30) });
    expect(tomorrow.body.promotion.code).toBe('MANANA');
  });
});
