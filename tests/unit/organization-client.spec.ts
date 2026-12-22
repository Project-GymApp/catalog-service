import 'reflect-metadata';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { OrganizationClient } from '../../src/clients/organization.client';
import { Metrics } from '../../src/observability/metrics';

describe('Organization client', () => {
  let body = '';
  let status = 200;
  const asked: string[] = [];
  let server: Server;
  let client: OrganizationClient;

  beforeAll(async () => {
    server = createServer((req, res) => asked.push(req.url!) && res.writeHead(status, { 'content-type': 'application/json' }).end(body));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    client = new OrganizationClient(new HttpService(axios.create()), new ConfigService({ ORGANIZATION_BASE_URL: base, DEPENDENCY_TIMEOUT_MS: 2000 }) as never, { token: async () => 'service' } as never, new Metrics());
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it.each([
    ['{"status":"ACTIVE"}', true],
    ['{"status":"INACTIVE"}', false],
  ])('reads %s', async (answer, active) => {
    body = answer;
    await expect(client.isActiveBranch('b', 't')).resolves.toBe(active);
  });

  it.each(['not json', '{}', '{"status":7}', '[]'])('treats %s as Organization failing', async (answer) => {
    body = answer;
    await expect(client.isActiveBranch('b', 't')).rejects.toMatchObject({ status: 503 });
    await expect(client.shownGym('fuerza-gym')).rejects.toMatchObject({ status: 503 });
  });

  it('asks each time whether a gym shows its page, and says so when it does not', async () => {
    const tenantId = '0b8f6a0e-6a3f-4a53-9d0c-0f7f3d9a1c11';
    body = JSON.stringify({ tenantId, slug: 'fuerza-gym', name: 'Fuerza', timezone: 'America/Bogota', activeBranchIds: [] });
    asked.length = 0;
    await expect(client.shownGym('fuerza-gym')).resolves.toMatchObject({ tenantId, activeBranchIds: [] });
    status = 404;
    await expect(client.shownGym('fuerza-gym')).rejects.toMatchObject({ status: 404, slug: 'page-not-found' });
    expect(asked).toEqual(Array(2).fill('/internal/v1/tenants/by-slug/fuerza-gym/page'));
    await expect(client.shownGym('../status')).rejects.toMatchObject({ status: 404, slug: 'page-not-found' });
    expect(asked).toHaveLength(2);
    status = 500;
    await expect(client.shownGym('fuerza-gym')).rejects.toMatchObject({ status: 503 });
    status = 200;
  });
});
