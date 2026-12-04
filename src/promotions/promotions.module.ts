import { Module } from '@nestjs/common';
import { PermissionGuard } from '../common/guards/permission.guard';
import { SessionGuard } from '../common/guards/session.guard';
import { PromotionsController } from './promotions.controller';
import { PromotionsService } from './promotions.service';

@Module({ controllers: [PromotionsController], providers: [PromotionsService, SessionGuard, PermissionGuard] })
export class PromotionsModule {}
