import 'reflect-metadata';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { OrganizationClient } from '../../src/clients/organization.client';

/** 011 FR-015: an answer Organization's C5 would never give counts as Organization failing. */
describe('Organization client', () => {
  let body = '';
  let server: Server;
  let client: OrganizationClient;

  beforeAll(async () => {
    server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(body));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    client = new OrganizationClient(new HttpService(axios.create()), new ConfigService({ ORGANIZATION_BASE_URL: base, DEPENDENCY_TIMEOUT_MS: 2000 }) as never);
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
  });
});
