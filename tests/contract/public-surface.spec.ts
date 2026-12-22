import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

describe('contract: the plans on the page of a gym, without a session (017)', () => {
  let service: RunningService;
  let gym: Gym;
  let slug: string;

  beforeAll(async () => {
    service = await RunningService.start({ PUBLIC_READS_PER_SOURCE_HOUR: '20' });
    gym = await Gym.open(service);
    slug = service.organization.page(gym.tenantId);
    await gym.plan();
  });

  afterAll(() => service.stop());

  const read = (code: string, from = '10.0.0.1') =>
    service.call('GET', `/public/v1/gyms/${code}/plans`, undefined, undefined, { 'X-Forwarded-For': from });

  it('answers what a session of the gym reads, keeps nothing and sets no cookie', async () => {
    const res = await read(slug);
    expect([res.status, res.body]).toEqual([200, (await gym.call('GET', '/api/v1/page-plans')).body]);
    expect(res.body.items).toHaveLength(1);
    expect([res.headers.get('cache-control'), res.headers.get('set-cookie')]).toEqual(['no-store', null]);
  });

  it('answers the same for a page that is off and a code nobody has', async () => {
    const off = service.organization.page(gym.tenantId);
    service.organization.hidePage(off);
    const problem = { type: 'https://virtue.app/errors/page-not-found', title: 'Page not found', status: 404, traceId: expect.any(String) };
    for (const code of [off, 'nadie', '%2e%2e%2fstatus']) {
      const res = await read(code);
      expect([res.status, res.body, res.headers.get('cache-control')]).toEqual([404, problem, 'no-store']);
    }
  });

  it('says it cannot tell when Organization does not answer', async () => {
    await service.organization.down();
    expect(await read(slug)).toMatchObject({ status: 503, body: { type: 'https://virtue.app/errors/dependency-unavailable' } });
    await service.organization.up();
    expect((await read(slug)).status).toBe(200);
  });

  it('limits a source, believing only the address the edge wrote', async () => {
    for (let i = 0; i < 20; i++) expect((await read(slug, `198.51.100.${i}, 203.0.113.7`)).status).toBe(200);
    const res = await read(slug, '198.51.100.99, 203.0.113.7');
    expect([res.status, res.body.type]).toEqual([429, 'https://virtue.app/errors/rate-limited']);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(3000);
    expect((await read(slug, '203.0.113.8')).status).toBe(200);
  });
});
