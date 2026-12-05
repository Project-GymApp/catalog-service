import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { OrganizationClient } from './organization.client';

@Module({ imports: [HttpModule], providers: [OrganizationClient], exports: [OrganizationClient] })
export class ClientsModule {}
