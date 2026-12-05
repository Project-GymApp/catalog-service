import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { OrganizationClient } from './organization.client';

/** Clients of peer services, built once in the core; HTTP through `@nestjs/axios` (011 R-711). */
@Module({ imports: [HttpModule], providers: [OrganizationClient], exports: [OrganizationClient] })
export class ClientsModule {}
