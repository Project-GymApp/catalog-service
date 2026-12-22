import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { decodeJwt } from 'jose';

export class FakeOrganization {
  private readonly branches = new Map<string, { tenantId: string; status: 'ACTIVE' | 'INACTIVE' }>();
  private readonly pages = new Map<string, string>();
  private server?: Server;
  port = 0;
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

  page(tenantId: string): string {
    const slug = `gym-${randomUUID().slice(0, 8)}`;
    this.pages.set(slug, tenantId);
    return slug;
  }

  close(branchId: string): void {
    this.branches.get(branchId)!.status = 'INACTIVE';
  }

  hidePage(slug: string): void {
    this.pages.delete(slug);
  }

  private open(tenantId: string): string[] {
    return this.of(tenantId).filter((b) => b.status === 'ACTIVE').map((b) => b.branchId);
  }

  private of(tenantId: string) {
    return [...this.branches].filter(([, b]) => b.tenantId === tenantId).map(([branchId, { status }]) => ({ branchId, name: 'Sede', status, city: 'Bogota' }));
  }

  private asService(claims: Record<string, unknown>, url: URL, tenantHeader: string | undefined): { status: number; body?: unknown } {
    const may = (scope: string) => claims.aud === 'organization' && String(claims.scope).split(' ').includes(scope);
    const slug = /^\/internal\/v1\/tenants\/by-slug\/([^/]+)\/page$/.exec(url.pathname)?.[1];
    if (slug) {
      if (!may('organization:public-page')) return { status: 403 };
      const tenantId = this.pages.get(slug);
      return tenantId
        ? { status: 200, body: { tenantId, slug, name: 'Gimnasio', timezone: 'America/Bogota', activeBranchIds: this.open(tenantId) } }
        : { status: 404 };
    }
    if (url.pathname !== '/internal/v1/branches') return { status: 404 };
    if (!may('organization:branches-list')) return { status: 403 };
    const all = this.of(tenantHeader ?? '');
    const from = Number(url.searchParams.get('cursor') ?? 0);
    return { status: 200, body: { items: all.slice(from, from + 1), nextCursor: from + 1 < all.length ? String(from + 1) : null } };
  }

  async up(): Promise<void> {
    const server = createServer((req, res) => {
      const auth = req.headers.authorization ?? '';
      this.seen.push(auth);
      const token = /^Bearer (.+)$/.exec(auth)?.[1];
      let claims: Record<string, unknown> = {};
      try {
        claims = token ? decodeJwt(token) : {};
      } catch {
        claims = {};
      }
      if (claims.token_use === 'service') {
        const { status, body } = this.asService(claims, new URL(req.url ?? '/', this.url), req.headers['x-virtue-tenant-id'] as string | undefined);
        return void res.writeHead(status, { 'content-type': 'application/json' }).end(body ? JSON.stringify(body) : undefined);
      }
      const { tenant } = claims;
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
