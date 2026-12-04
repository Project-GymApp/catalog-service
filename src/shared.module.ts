import { type DynamicModule, type INestApplicationContext, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrganizationClient } from './clients/organization.client';
import { OutboxService } from './messaging/outbox.service';
import { Metrics } from './observability/metrics';
import { Keys } from './security/keys.service';

/** What feature modules may inject from the core. */
const SHARED = [ConfigService, Metrics, Keys, OrganizationClient, OutboxService];

@Module({})
export class SharedModule {
  static from(core: INestApplicationContext): DynamicModule {
    return {
      module: SharedModule,
      global: true,
      providers: SHARED.map((token) => ({ provide: token, useValue: core.get(token, { strict: false }) })),
      exports: SHARED,
    };
  }
}
