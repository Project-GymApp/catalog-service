import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair, type KeyLike } from 'jose';

/** The four codes this service checks. */
export const ALL_PERMS = ['plans.read', 'plans.write', 'promotions.read', 'promotions.write'];

/**
 * A stand-in for Auth's key set: one RS256 key, published as a JWKS on a local
 * port, and the two kinds of token Auth issues - service tokens and
 * staff sessions - so every token refusal can be tested exactly.
 */
export class TestIssuer {
  private constructor(
    private readonly key: KeyLike,
    private readonly server: Server,
    readonly jwksUrl: string,
  ) {}

  static async start(): Promise<TestIssuer> {
    const { privateKey, publicKey } = await generateKeyPair('RS256', { modulusLength: 2048 });
    const jwk = { ...(await exportJWK(publicKey)), kid: 'test-1', alg: 'RS256', use: 'sig' };
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return new TestIssuer(privateKey, server, `http://127.0.0.1:${port}/jwks.json`);
  }

  /** A service token as Auth issues it; every field overridable to build a wrong one. */
  service(opts: { aud?: string; scope?: string; expiresIn?: number; typ?: string; tokenUse?: string } = {}): Promise<string> {
    opts = { aud: 'catalog', scope: 'catalog:purchasable-terms catalog:branch-plans', ...opts };
    const now = Math.floor(Date.now() / 1000);
    const exp = now + (opts.expiresIn ?? 300);
    return new SignJWT({ scope: opts.scope ?? 'audit:activity-read', token_use: opts.tokenUse ?? 'service' })
      .setProtectedHeader({ alg: 'RS256', typ: opts.typ ?? 'svc+jwt', kid: 'test-1' })
      .setIssuer('virtue-auth')
      .setSubject('reporting')
      .setAudience(opts.aud ?? 'audit')
      .setIssuedAt(Math.min(now, exp - 1))
      .setExpirationTime(exp)
      .setJti(randomUUID())
      .sign(this.key);
  }

  /** A client session (013): `client`, and no staff, perms, audience or token_use. */
  clientSession(tenantId: string, clientId: string = randomUUID()): Promise<string> {
    return new SignJWT({ tenant: tenantId, client: clientId })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'test-1' })
      .setIssuer('virtue-auth')
      .setSubject(randomUUID())
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(this.key);
  }

  /** A staff session: no audience, no scope, no token_use. */
  session(tenantId: string, perms: string[] = ALL_PERMS, staffId: string = randomUUID()): Promise<string> {
    return new SignJWT({ tenant: tenantId, staff: staffId, perms })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'test-1' })
      .setIssuer('virtue-auth')
      .setSubject(randomUUID())
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(this.key);
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server.close(() => resolve()));
  }
}
