import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { setContextTenant } from '../../observability/correlation';
import { Keys } from '../../security/keys.service';
import { ApiError } from '../errors/api-error';
import type { GymRequest } from '../interfaces/gym-request.interface';
import { verifySession } from '../verify-session';

@Injectable()
export class GymSessionGuard implements CanActivate {
  constructor(private readonly keys: Keys) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<GymRequest>();
    const { token, tenantId, payload } = await verifySession(this.keys, req);
    const holder = payload.staff ?? payload.client;
    if (typeof holder !== 'string' || !isUUID(holder, 'loose')) throw ApiError.unauthorized();
    req.gym = { tenantId, token };
    setContextTenant(tenantId);
    return true;
  }
}
