import { Module } from '@nestjs/common';
import { ServiceTokenGuard } from '../common/guards/service-token.guard';
import { PurchasableController } from './purchasable.controller';
import { PurchasableService } from './purchasable.service';

@Module({ controllers: [PurchasableController], providers: [PurchasableService, ServiceTokenGuard] })
export class PurchasableModule {}
