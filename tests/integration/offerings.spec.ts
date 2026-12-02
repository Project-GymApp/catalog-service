import { randomUUID } from 'node:crypto';
import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** User Story 1, FR-006: a branch is confirmed with Organization before a plan is offered there. */
describe('offerings (US1)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('confirms each branch with Organization, forwarding the staff session', async () => {
    const before = service.organization.seen.length;
    await gym.plan({ branchIds: [gym.branch(), gym.branch()] });
    const sent = service.organization.seen.slice(before);
    expect(sent).toEqual([`Bearer ${gym.token}`, `Bearer ${gym.token}`]);
  });

  it.each([
    ['an unknown branch', () => randomUUID()],
    ['a closed branch', () => gym.branch('INACTIVE')],
    ["another gym's branch", () => service.organization.branch(randomUUID())],
  ])('refuses %s with 422 and creates nothing', async (_n, branch) => {
    const name = `Rechazado ${randomUUID().slice(0, 6)}`;
    const res = await gym.call('POST', '/api/v1/plans', { name, durationValue: 1, durationUnit: 'MONTH', basePrice: 1, branchIds: [branch()] });
    expect(res.status).toBe(422);
    expect(res.body.type).toMatch(/branch-not-active$/);
    expect(await asOwner('SELECT 1 FROM plans WHERE tenant_id = $1 AND name = $2', [gym.tenantId, name])).toEqual([]);
  });

  it('refuses with 503 and changes nothing while Organization does not answer', async () => {
    const plan = await gym.plan();
    await service.organization.down();
    try {
      const res = await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { branchIds: [...plan.branchIds, randomUUID()] }, { 'If-Match': '"1"' });
      expect(res.status).toBe(503);
      expect((await gym.call('GET', `/api/v1/plans/${plan.planId}`)).body).toEqual(expect.objectContaining({ version: 1, branchIds: plan.branchIds }));
    } finally {
      await service.organization.up();
    }
  });

  it('switches an offering off and on again without deleting it; a plan offered nowhere is listed for no branch', async () => {
    const a = gym.branch();
    const plan = await gym.plan({ branchIds: [a] });
    const off = await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { branchIds: [] }, { 'If-Match': '"1"' });
    expect(off.body.branchIds).toEqual([]);
    expect((await gym.branchPlans(a)).body.items).toEqual([]);
    expect(await asOwner('SELECT active FROM plan_branches WHERE plan_id = $1', [plan.planId])).toEqual([{ active: false }]);

    const on = await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { branchIds: [a] }, { 'If-Match': '"2"' });
    expect(on.body.branchIds).toEqual([a]);
    expect(await asOwner('SELECT active FROM plan_branches WHERE plan_id = $1', [plan.planId])).toEqual([{ active: true }]);
  });
});
