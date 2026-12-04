import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { DatabaseModule } from '../database/database.module';
import { MessagingModule } from '../messaging/messaging.module';
import { ObservabilityModule } from '../observability/observability.module';
import { PromotionScheduler } from './promotion.scheduler';

/** The promotion scheduler, once per process, in the core; stopped before the data source closes. */
@Module({ imports: [ObservabilityModule, DatabaseModule, MessagingModule], providers: [PromotionScheduler], exports: [PromotionScheduler] })
export class SchedulerModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(
    private readonly scheduler: PromotionScheduler,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  onApplicationBootstrap(): void {
    this.scheduler.start(this.config.get('SCHEDULER_INTERVAL_MS', { infer: true }));
  }

  onModuleDestroy(): void {
    this.scheduler.stop();
  }
}
