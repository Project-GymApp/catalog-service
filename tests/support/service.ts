import type { INestApplicationContext } from '@nestjs/common';
import { createCore, serve, shutdown } from '../../src/app';
import type { Listeners } from '../../src/common/interfaces/listeners.interface';
import { appUrl, ownerUrl } from './db';
import { FakeOrganization } from './organization';
import { TestIssuer } from './tokens';

/**
 * One running instance with its own token issuer and Organization stand-in, and
 * small helpers to call it as a staff member or as a service-token caller.
 */
export class RunningService {
  private constructor(
    readonly core: INestApplicationContext,
    readonly listeners: Listeners,
    readonly issuer: TestIssuer,
    readonly organization: FakeOrganization,
    readonly base: string,
  ) {}

  static async start(overrides: Record<string, string> = {}): Promise<RunningService> {
    const issuer = await TestIssuer.start();
    const organization = await FakeOrganization.start();
    const core = await createCore({
      DATABASE_URL: appUrl(),
      MIGRATION_DATABASE_URL: ownerUrl(),
      BROKER_URL: process.env.TEST_AMQP_URL!,
      AUTH_JWKS_URL: issuer.jwksUrl,
      ORGANIZATION_BASE_URL: organization.url,
      RELAY_INTERVAL_MS: '200',
      SCHEDULER_INTERVAL_MS: '500',
      ...overrides,
    });
    const listeners = await serve(core, { application: 0, management: 0 });
    const base = (await listeners.application.getUrl()).replace('[::1]', '127.0.0.1');
    return new RunningService(core, listeners, issuer, organization, base);
  }

  async managementUrl(): Promise<string> {
    return (await this.listeners.management.getUrl()).replace('[::1]', '127.0.0.1');
  }

  /** A JSON call with `token` as bearer; returns status, parsed body and headers. */
  async call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (text ? JSON.parse(text) : undefined) as any, etag: res.headers.get('etag') };
  }

  async stop(): Promise<void> {
    await shutdown(this.core, this.listeners);
    await this.organization.down();
    await this.issuer.stop();
  }
}
