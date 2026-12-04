import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { loadConfig } from './config/app-config';
import { DatabaseModule } from './database/database.module';
import { MessagingModule } from './messaging/messaging.module';
import { ObservabilityModule } from './observability/observability.module';
import { OrganizationClient } from './offerings/organization.client';
import { SchedulerModule } from './promotions/scheduler.module';
import { Keys } from './security/keys.service';

/**
 * Everything the two listeners share, built once (as 004 and 006): the
 * configuration, the pool, Auth's key set, the Organization client, the broker,
 * the relay, the promotion scheduler and the metrics registry. Configuration is
 * validated from `env` alone and never written back into process.env.
 */
@Module({})
export class CoreModule {
  static forRoot(env: NodeJS.ProcessEnv = process.env): DynamicModule {
    return {
      module: CoreModule,
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, skipProcessEnv: true, load: [() => ({ ...loadConfig(env) })] }),
        ObservabilityModule,
        DatabaseModule,
        MessagingModule,
        SchedulerModule,
      ],
      providers: [Keys, OrganizationClient],
      exports: [Keys, OrganizationClient],
    };
  }
}
