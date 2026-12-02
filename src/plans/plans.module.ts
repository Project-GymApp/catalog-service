import { Module } from '@nestjs/common';
import { PermissionGuard, SessionGuard } from '../security/session.guard';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';

@Module({ controllers: [PlansController], providers: [PlansService, SessionGuard, PermissionGuard] })
export class PlansModule {}
