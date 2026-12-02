import { randomUUID } from 'node:crypto';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** 001 C21 *Contract tests* on C8 and C9 (FR-016). */
describe('C8 and C9 accept only a service token for catalog with the route scope', () => {
  let service: RunningService;
  let gym: Gym;
  let planId: string;
  let branchId: string;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
    branchId = gym.branch();
    planId = (await gym.plan({ branchIds: [branchId] })).planId;
  });

  afterAll(() => service.stop());

  const routes = () => [
    ['C8', `/internal/v1/plans/${planId}/purchasable-terms?branchId=${branchId}`, 'catalog:purchasable-terms', 'catalog:branch-plans'],
    ['C9', `/internal/v1/branches/${branchId}/plans`, 'catalog:branch-plans', 'catalog:purchasable-terms'],
  ] as const;

  const status = async (path: string, token?: string, tenant: string = gym.tenantId) =>
    (await service.call('GET', path, token, undefined, { 'X-Virtue-Tenant-Id': tenant })).status;

  it.each([0, 1])('route %#: the five C21 cases', async (i) => {
    const [, path, scope, other] = routes()[i];
    expect(await status(path)).toBe(401);
    expect(await status(path, gym.token)).toBe(401);
    expect(await status(path, await service.issuer.service({ aud: 'people', scope }))).toBe(401);
    expect(await status(path, await service.issuer.service({ scope, expiresIn: -120 }))).toBe(401);
    expect(await status(path, await service.issuer.service({ scope, typ: 'JWT' }))).toBe(401);
    expect(await status(path, await service.issuer.service({ scope: other }))).toBe(403);
    expect(await status(path, await service.issuer.service({ scope }))).toBe(200);
  });

  it('checks the gym header only after the token', async () => {
    const [, path, scope] = routes()[0];
    expect(await status(path, undefined, 'not-a-gym')).toBe(401);
    expect(await status(path, await service.issuer.service({ scope }), 'not-a-gym')).toBe(400);
    expect((await service.call('GET', path, await service.issuer.service({ scope }))).status).toBe(400);
  });

  it('a service token is not a staff session', async () => {
    expect((await service.call('GET', '/api/v1/plans', await service.issuer.service())).status).toBe(401);
    expect(randomUUID()).toBeDefined();
  });
});
