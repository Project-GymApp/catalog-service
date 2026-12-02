import { Module } from '@nestjs/common';
import { PermissionGuard, SessionGuard } from '../security/session.guard';
import { PromotionsController } from './promotions.controller';
import { PromotionsService } from './promotions.service';

@Module({ controllers: [PromotionsController], providers: [PromotionsService, SessionGuard, PermissionGuard] })
export class PromotionsModule {}
