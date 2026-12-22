import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

describe('the plans a gym shows (017 US5)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('lists what is active, shown and sold at an open branch, by price, to staff and clients alike', async () => {
    const [centre, north, closed] = [gym.branch(), gym.branch(), gym.branch()];
    const year = await gym.plan({ name: 'Anual', description: 'Todo el año', basePrice: 900000, durationUnit: 'YEAR', branchIds: [centre, closed] });
    const month = await gym.plan({ name: 'Mensual', basePrice: 80000, branchIds: [centre, north] });
    await gym.plan({ name: 'Convenio', basePrice: 100, branchIds: [centre], shownOnPage: false });
    await gym.plan({ name: 'Solo cerrada', basePrice: 200, branchIds: [closed] });
    const gone = await gym.plan({ name: 'Viejo', basePrice: 300, branchIds: [centre] });
    await gym.call('POST', `/api/v1/plans/${gone.planId}/archive`, undefined, { 'If-Match': '"1"' });
    await gym.promotion([month.planId]);
    service.organization.close(closed);

    const staff = await gym.call('GET', '/api/v1/page-plans');
    expect([staff.status, staff.body]).toEqual([200, {
      items: [
        { planId: month.planId, name: 'Mensual', description: null, durationValue: 1, durationUnit: 'MONTH', basePrice: 80000, branchIds: [centre, north].sort() },
        { planId: year.planId, name: 'Anual', description: 'Todo el año', durationValue: 1, durationUnit: 'YEAR', basePrice: 900000, branchIds: [centre] },
      ],
    }]);
    const client = await service.call('GET', '/api/v1/page-plans', await service.issuer.clientSession(gym.tenantId));
    expect(client.body).toEqual(staff.body);
  });

  it('shows a new plan unless told otherwise, and hides it by an edit with its version and its event', async () => {
    const plan = await gym.plan();
    expect(plan).toMatchObject({ shownOnPage: true });
    const path = `/api/v1/plans/${plan.planId}`;
    const hidden = await gym.call('PATCH', path, { shownOnPage: false }, { 'If-Match': '"1"' });
    expect([hidden.status, hidden.body]).toEqual([200, expect.objectContaining({ shownOnPage: false, version: 2 })]);
    expect((await gym.call('PATCH', path, { shownOnPage: true }, { 'If-Match': '"1"' })).status).toBe(412);
    expect((await gym.call('PATCH', path, { shownOnPage: 'no' }, { 'If-Match': '"2"' })).status).toBe(400);
    expect((await gym.call('GET', '/api/v1/page-plans')).body.items.map((p: { planId: string }) => p.planId)).not.toContain(plan.planId);
  });

  it('a hidden plan is still sold at the front desk', async () => {
    const branch = gym.branch();
    const plan = await gym.plan({ branchIds: [branch], shownOnPage: false });
    expect(await gym.terms(plan.planId, { branchId: branch })).toMatchObject({ status: 200, body: { shownOnPage: false } });
    expect((await gym.branchPlans(branch)).body.items).toHaveLength(1);
  });

  it('needs Organization to say which branches are open, and somebody of the gym', async () => {
    await service.organization.down();
    expect((await gym.call('GET', '/api/v1/page-plans')).status).toBe(503);
    await service.organization.up();
    expect((await service.call('GET', '/api/v1/page-plans')).status).toBe(401);
    expect((await service.call('GET', '/api/v1/page-plans', await service.issuer.service())).status).toBe(401);
  });
});
