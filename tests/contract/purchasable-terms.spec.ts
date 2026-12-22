import { randomUUID } from 'node:crypto';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

describe('C8 and C9 (US2)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('C8 returns every field, in one answer, with no promotion when no code is given', async () => {
    const [a, b] = [gym.branch(), gym.branch()];
    const yoga = gym.activity();
    const plan = await gym.plan({ name: 'Mensual Full', description: 'Todo', durationValue: 1, durationUnit: 'MONTH', basePrice: 120000, branchIds: [a, b], includedActivityIds: [yoga] });
    const started = Date.now();
    const res = await gym.terms(plan.planId, { branchId: a });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      planId: plan.planId,
      name: 'Mensual Full',
      description: 'Todo',
      durationValue: 1,
      durationUnit: 'MONTH',
      basePrice: 120000,
      shownOnPage: true,
      offeredBranchIds: [a, b].sort(),
      includedActivityIds: [yoga],
      promotion: null,
    });
  });

  it('refuses an archived plan, a plan not offered at the branch, and an unknown plan', async () => {
    const a = gym.branch();
    const plan = await gym.plan({ branchIds: [a] });
    expect((await gym.terms(plan.planId, { branchId: gym.branch() })).body.type).toMatch(/not-offered-here$/);
    await gym.call('POST', `/api/v1/plans/${plan.planId}/archive`, undefined, { 'If-Match': '"1"' });
    const archived = await gym.terms(plan.planId, { branchId: a });
    expect([archived.status, archived.body.type]).toEqual([409, expect.stringMatching(/plan-archived$/)]);
    expect((await gym.terms(randomUUID(), { branchId: a })).status).toBe(404);
  });

  it('C9 lists active plans offered at the branch, by name, paged, never archived', async () => {
    const own = await Gym.open(service);
    const branch = own.branch();
    await own.plan({ name: 'Beta', branchIds: [branch] });
    const gone = await own.plan({ name: 'Alfa', branchIds: [branch] });
    await own.plan({ name: 'Gamma', branchIds: [branch] });
    await own.plan({ name: 'Elsewhere', branchIds: [own.branch()] });
    await own.call('POST', `/api/v1/plans/${gone.planId}/archive`, undefined, { 'If-Match': '"1"' });

    const first = await own.branchPlans(branch, '?limit=1');
    expect(first.body.items).toEqual([expect.objectContaining({ name: 'Beta', basePrice: 120000, durationValue: 1, durationUnit: 'MONTH' })]);
    const second = await own.branchPlans(branch, `?limit=1&cursor=${first.body.nextCursor}`);
    expect(second.body.items.map((p: { name: string }) => p.name)).toEqual(['Gamma']);
    expect(second.body.nextCursor).toBeNull();
  });
});
