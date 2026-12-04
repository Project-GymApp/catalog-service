import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule } from './clients/clients.module';
import { loadConfig } from './config/app-config';
import { DatabaseModule } from './database/database.module';
import { MessagingModule } from './messaging/messaging.module';
import { ObservabilityModule } from './observability/observability.module';
import { SchedulerModule } from './promotions/scheduler.module';
import { Keys } from './security/keys.service';

/**
 * Everything the two listeners share, built once (as 004 and 006): the
 * configuration, the data source, Auth's key set, the Organization client, the broker,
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
        ClientsModule,
        MessagingModule,
        SchedulerModule,
      ],
      providers: [Keys],
      exports: [Keys],
    };
  }
}
