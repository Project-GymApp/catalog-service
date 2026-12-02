import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** User Story 1, FR-001-FR-002, FR-007: an owner builds the gym's offer. */
describe('plans (US1)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('creates a plan with every field and returns it with an ETag', async () => {
    const branch = gym.branch();
    const res = await gym.call('POST', '/api/v1/plans', {
      name: '  Mensual Full ', description: 'Acceso total', durationValue: 1, durationUnit: 'MONTH', basePrice: 120000.5, branchIds: [branch],
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual(expect.objectContaining({
      name: 'Mensual Full', description: 'Acceso total', durationValue: 1, durationUnit: 'MONTH', basePrice: 120000.5,
      status: 'ACTIVE', branchIds: [branch], version: 1,
    }));
    expect(res.etag).toBe('"1"');
  });

  it.each([
    ['a zero duration', { durationValue: 0 }],
    ['an unknown unit', { durationUnit: 'FORTNIGHT' }],
    ['a negative price', { basePrice: -1 }],
    ['a price finer than a cent', { basePrice: 10.005 }],
    ['an empty name', { name: '   ' }],
    ['an unknown field', { colour: 'red' }],
  ])('refuses %s', async (_n, bad) => {
    const res = await gym.call('POST', '/api/v1/plans', { name: 'X', durationValue: 1, durationUnit: 'DAY', basePrice: 1, branchIds: [], ...bad });
    expect(res.status).toBe(400);
  });

  it('refuses a duplicate name ignoring case and spaces, archived plans included', async () => {
    const plan = await gym.plan({ name: 'Trimestral' });
    expect((await gym.call('POST', '/api/v1/plans', { name: ' trimestral ', durationValue: 3, durationUnit: 'MONTH', basePrice: 1, branchIds: [] })).body.type)
      .toMatch(/name-taken$/);
    await gym.call('POST', `/api/v1/plans/${plan.planId}/archive`, undefined, { 'If-Match': '"1"' });
    expect((await gym.call('POST', '/api/v1/plans', { name: 'TRIMESTRAL', durationValue: 3, durationUnit: 'MONTH', basePrice: 1, branchIds: [] })).status).toBe(409);
  });

  it('lists by name, filters by status, branch and text, and pages', async () => {
    const own = await Gym.open(service);
    const branch = own.branch();
    await own.plan({ name: 'Anual', branchIds: [branch] });
    await own.plan({ name: 'Bimestral', branchIds: [] });
    await own.plan({ name: 'Clase suelta', branchIds: [branch] });

    const all = await own.call('GET', '/api/v1/plans?limit=2');
    expect(all.body.items.map((p: { name: string }) => p.name)).toEqual(['Anual', 'Bimestral']);
    const next = await own.call('GET', `/api/v1/plans?limit=2&cursor=${all.body.nextCursor}`);
    expect(next.body.items.map((p: { name: string }) => p.name)).toEqual(['Clase suelta']);
    expect(next.body.nextCursor).toBeNull();

    const atBranch = await own.call('GET', `/api/v1/plans?branchId=${branch}`);
    expect(atBranch.body.items.map((p: { name: string }) => p.name)).toEqual(['Anual', 'Clase suelta']);
    expect((await own.call('GET', '/api/v1/plans?q=MESTR')).body.items.map((p: { name: string }) => p.name)).toEqual(['Bimestral']);
    expect((await own.call('GET', '/api/v1/plans?status=ARCHIVED')).body.items).toEqual([]);
  });

  it('requires plans.read to read and plans.write to change', async () => {
    const reader = await Gym.open(service, ['plans.read']);
    expect((await reader.call('GET', '/api/v1/plans')).status).toBe(200);
    expect((await reader.call('POST', '/api/v1/plans', { name: 'X', durationValue: 1, durationUnit: 'DAY', basePrice: 1, branchIds: [] })).status).toBe(403);
    const nobody = await Gym.open(service, []);
    expect((await nobody.call('GET', '/api/v1/plans')).status).toBe(403);
    expect((await service.call('GET', '/api/v1/plans')).status).toBe(401);
  });
});
