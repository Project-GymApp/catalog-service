import { Module } from '@nestjs/common';
import { ServiceTokenGuard } from '../security/service-token.guard';
import { PurchasableController } from './purchasable.controller';

/** C8 and C9 - on 8086 under /internal/v1, service tokens only. */
@Module({ controllers: [PurchasableController], providers: [ServiceTokenGuard] })
export class PurchasableModule {}
