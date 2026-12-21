import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { decodeJwt } from 'jose';

/**
 * A stand-in for Scheduling's C34: a service token for it with the scope, the gym in the header,
 * another gym's activity a 404. `down()` makes it unreachable.
 */
export class FakeScheduling {
  private readonly activities = new Map<string, { tenantId: string; status: 'ACTIVE' | 'ARCHIVED' }>();
  private server?: Server;
  port = 0;

  static async start(): Promise<FakeScheduling> {
    const fake = new FakeScheduling();
    await fake.up();
    return fake;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  activity(tenantId: string, status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE'): string {
    const id = randomUUID();
    this.activities.set(id, { tenantId, status });
    return id;
  }

  archive(id: string): void {
    this.activities.get(id)!.status = 'ARCHIVED';
  }

  async up(): Promise<void> {
    const server = createServer((req, res) => {
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const claims = token ? decodeJwt(token) : {};
      if (claims.aud !== 'scheduling' || claims.scope !== 'scheduling:activity-read') return void res.writeHead(401).end();
      const id = /^\/internal\/v1\/activities\/([^/]+)$/.exec(req.url ?? '')?.[1];
      const activity = id ? this.activities.get(id) : undefined;
      if (!activity || activity.tenantId !== req.headers['x-virtue-tenant-id']) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ activityId: id, name: 'Yoga', kind: 'INCLUDED', status: activity.status }));
    });
    await new Promise<void>((resolve) => server.listen(this.port, '127.0.0.1', resolve));
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
  }

  async down(): Promise<void> {
    const s = this.server;
    this.server = undefined;
    if (s) await new Promise<void>((resolve) => { s.closeAllConnections(); s.close(() => resolve()); });
  }
}
