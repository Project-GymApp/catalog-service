import { asOwner, outbox } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** User Story 4, FR-003-FR-005, R-311: the catalog evolves; nothing is deleted; edits do not collide. */
describe('plan lifecycle (US4)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('a change is what C8 hands out next; the event names the changed fields only', async () => {
    const plan = await gym.plan({ basePrice: 100000 });
    const res = await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { basePrice: 110000, durationValue: 2, description: 'Nuevo' }, { 'If-Match': '"1"' });
    expect([res.status, res.etag]).toEqual([200, '"2"']);
    expect((await gym.terms(plan.planId, { branchId: plan.branchIds[0] })).body).toEqual(expect.objectContaining({ basePrice: 110000, durationValue: 2, description: 'Nuevo' }));
    const updated = (await outbox(gym.tenantId)).filter((e) => e.eventType === 'catalog.plan.updated').pop()!;
    expect(updated.payload).toEqual({ planId: plan.planId, changedFields: ['description', 'duration', 'basePrice'] });
  });

  it('a change that changes nothing is not a new version and announces nothing', async () => {
    const plan = await gym.plan({ basePrice: 5000 });
    const before = (await outbox(gym.tenantId)).length;
    const res = await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { basePrice: 5000 }, { 'If-Match': '"1"' });
    expect(res.body.version).toBe(1);
    expect((await outbox(gym.tenantId)).length).toBe(before);
  });

  it('archive hides from sale but not from staff; reactivate restores; both idempotent; nothing deleted', async () => {
    const plan = await gym.plan();
    const archived = await gym.call('POST', `/api/v1/plans/${plan.planId}/archive`, undefined, { 'If-Match': '"1"' });
    expect(archived.body).toEqual(expect.objectContaining({ status: 'ARCHIVED', version: 2 }));
    expect((await gym.call('POST', `/api/v1/plans/${plan.planId}/archive`, undefined, { 'If-Match': '"1"' })).body.version).toBe(2);
    expect((await gym.branchPlans(plan.branchIds[0])).body.items).toEqual([]);
    expect((await gym.call('GET', `/api/v1/plans/${plan.planId}`)).body.status).toBe('ARCHIVED');

    const back = await gym.call('POST', `/api/v1/plans/${plan.planId}/reactivate`, undefined, { 'If-Match': '"2"' });
    expect(back.body.status).toBe('ACTIVE');
    expect((await gym.terms(plan.planId, { branchId: plan.branchIds[0] })).status).toBe(200);

    const events = (await outbox(gym.tenantId)).filter((e) => (e.payload as { planId?: string }).planId === plan.planId).map((e) => e.eventType);
    expect(events).toEqual(['catalog.plan.created', 'catalog.plan.archived', 'catalog.plan.reactivated']);
    expect(await asOwner('SELECT count(*)::int AS n FROM plans WHERE id = $1', [plan.planId])).toEqual([{ n: 1 }]);
  });

  it('a second edit from the same version is refused; a missing If-Match is 428', async () => {
    const plan = await gym.plan();
    const first = gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { description: 'A' }, { 'If-Match': '"1"' });
    const second = gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { description: 'B' }, { 'If-Match': '"1"' });
    const statuses = (await Promise.all([first, second])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 412]);
    expect((await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { description: 'C' })).status).toBe(428);
  });
});
