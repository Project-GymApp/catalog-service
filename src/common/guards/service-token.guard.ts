import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { jwtVerify } from 'jose';
import { setContextTenant } from '../../observability/correlation';
import { Keys } from '../../security/keys.service';
import { SCOPE } from '../decorators/requires-service-scope.decorator';
import { ApiError } from '../errors/api-error';
import type { ServiceRequest } from '../interfaces/service-request.interface';

/**
 * 001 C21 for C8 and C9 (research R-308): RS256, issuer, typ `svc+jwt`,
 * `token_use` service, audience `catalog`, 30 s skew - else 401; the route's
 * scope - else 403. Only then is the gym header read.
 */
export const AUDIENCE = 'catalog';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ServiceTokenGuard implements CanActivate {
  constructor(
    private readonly keys: Keys,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ServiceRequest>();
    const token = /^Bearer (\S+)$/.exec(req.header('authorization') ?? '')?.[1];
    if (!token) throw ApiError.unauthorized();

    let payload;
    try {
      ({ payload } = await jwtVerify(token, this.keys.jwks, {
        algorithms: ['RS256'],
        issuer: 'virtue-auth',
        audience: AUDIENCE,
        typ: 'svc+jwt',
        clockTolerance: 30,
        requiredClaims: ['exp'],
      }));
    } catch {
      throw ApiError.unauthorized();
    }
    if (payload.token_use !== 'service') throw ApiError.unauthorized();
    const required = this.reflector.getAllAndOverride<string | undefined>(SCOPE, [context.getHandler(), context.getClass()]);
    const scopes = typeof payload.scope === 'string' ? payload.scope.split(' ') : [];
    if (!required || !scopes.includes(required)) throw ApiError.forbidden();

    const tenant = req.header('x-virtue-tenant-id');
    if (!tenant || !UUID.test(tenant)) throw ApiError.badRequest(['X-Virtue-Tenant-Id']);
    req.tenantId = tenant.toLowerCase();
    setContextTenant(req.tenantId);
    return true;
  }
}
