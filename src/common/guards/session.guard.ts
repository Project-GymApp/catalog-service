import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { isUUID } from 'class-validator';
import { setContextTenant } from '../../observability/correlation';
import { Keys } from '../../security/keys.service';
import { ApiError } from '../errors/api-error';
import type { Session } from '../interfaces/session.interface';
import { verifySession } from '../verify-session';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly keys: Keys) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { auth?: Session }>();
    const { token, tenantId, payload } = await verifySession(this.keys, req);
    const { staff, perms } = payload;
    if (typeof staff !== 'string' || !isUUID(staff, 'loose')) throw ApiError.unauthorized();

    req.auth = {
      tenantId,
      staffId: staff.toLowerCase(),
      perms: Array.isArray(perms) ? perms.filter((p): p is string => typeof p === 'string') : [],
      token,
    };
    setContextTenant(req.auth.tenantId);
    return true;
  }
}
