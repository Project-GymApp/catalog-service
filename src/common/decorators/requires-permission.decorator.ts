import { SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import { PermissionGuard } from '../guards/permission.guard';
import { SessionGuard } from '../guards/session.guard';

export const PERMISSION = 'virtue:permission';

export function RequiresPermission(code: string): MethodDecorator & ClassDecorator {
  return applyDecorators(SetMetadata(PERMISSION, code), UseGuards(SessionGuard, PermissionGuard));
}
