import { Module } from '@nestjs/common';
import { PermissionGuard } from '../common/guards/permission.guard';
import { SessionGuard } from '../common/guards/session.guard';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';

@Module({ controllers: [PlansController], providers: [PlansService, SessionGuard, PermissionGuard] })
export class PlansModule {}
