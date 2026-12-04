import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSION } from '../decorators/requires-permission.decorator';
import { ApiError } from '../errors/api-error';
import type { AuthenticatedRequest } from '../interfaces/session.interface';

/** The session holds the route's permission, else 403. Runs after SessionGuard. */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const code = this.reflector.getAllAndOverride<string | undefined>(PERMISSION, [context.getHandler(), context.getClass()]);
    const req = context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>();
    if (!code || !req.auth || !req.auth.perms.includes(code)) throw ApiError.forbidden();
    return true;
  }
}
