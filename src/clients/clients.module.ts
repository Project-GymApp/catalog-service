import { Module } from '@nestjs/common';
import { OrganizationClient } from './organization.client';

/** Clients of peer services, built once in the core. */
@Module({ providers: [OrganizationClient], exports: [OrganizationClient] })
export class ClientsModule {}
