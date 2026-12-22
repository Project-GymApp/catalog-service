import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { OrganizationClient } from '../clients/organization.client';
import { GymSessionGuard } from '../common/guards/gym-session.guard';
import type { GymRequest } from '../common/interfaces/gym-request.interface';
import { PagePlansService } from './page-plans.service';

@Controller('api/v1/page-plans')
@UseGuards(GymSessionGuard)
export class PagePlansController {
  constructor(
    private readonly organization: OrganizationClient,
    private readonly plans: PagePlansService,
  ) {}

  @Get()
  async list(@Req() req: GymRequest) {
    const { tenantId } = req.gym!;
    return this.plans.list(tenantId, await this.organization.activeBranchIds(tenantId));
  }
}
