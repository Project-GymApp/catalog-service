import { Module } from '@nestjs/common';
import { GymSessionGuard } from '../common/guards/gym-session.guard';
import { PublicReadLimitGuard } from '../common/guards/public-read-limit.guard';
import { PagePlansController } from './page-plans.controller';
import { PagePlansService } from './page-plans.service';
import { PublicPlansController } from './public-plans.controller';

@Module({
  controllers: [PagePlansController, PublicPlansController],
  providers: [PagePlansService, GymSessionGuard, PublicReadLimitGuard],
})
export class PagePlansModule {}
