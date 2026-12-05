import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { decodeJwt } from 'jose';

/**
 * A stand-in for Organization's branch check. Like the real one, it answers only a
 * forwarded staff session and takes the gym from it, so a branch of another
 * gym is a 404. `down()` makes it unreachable.
 */
export class FakeOrganization {
  private readonly branches = new Map<string, { tenantId: string; status: 'ACTIVE' | 'INACTIVE' }>();
  private server?: Server;
  port = 0;
  /** Every Authorization header received, to prove the session was forwarded. */
  readonly seen: string[] = [];

  static async start(): Promise<FakeOrganization> {
    const org = new FakeOrganization();
    await org.up();
    return org;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  branch(tenantId: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE'): string {
    const id = randomUUID();
    this.branches.set(id, { tenantId, status });
    return id;
  }

  async up(): Promise<void> {
    const server = createServer((req, res) => {
      const auth = req.headers.authorization ?? '';
      this.seen.push(auth);
      const token = /^Bearer (.+)$/.exec(auth)?.[1];
      let tenant: unknown;
      try {
        tenant = token ? decodeJwt(token).tenant : undefined;
      } catch {
        tenant = undefined;
      }
      if (typeof tenant !== 'string') return void res.writeHead(401).end();
      const id = /^\/internal\/v1\/branches\/([^/]+)$/.exec(req.url ?? '')?.[1];
      const branch = id ? this.branches.get(id) : undefined;
      if (!branch || branch.tenantId !== tenant) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ branchId: id, name: 'Sede', status: branch.status, city: 'Bogota' }));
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
