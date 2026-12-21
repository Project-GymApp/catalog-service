import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ObservabilityModule } from '../observability/observability.module';
import { OrganizationClient } from './organization.client';
import { SchedulingClient } from './scheduling.client';
import { ServiceTokenClient } from './service-token.client';

@Module({
  imports: [HttpModule, ObservabilityModule],
  providers: [OrganizationClient, ServiceTokenClient, SchedulingClient],
  exports: [OrganizationClient, SchedulingClient],
})
export class ClientsModule {}
