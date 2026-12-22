import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { OrganizationClient } from '../clients/organization.client';
import { PublicReadLimitGuard } from '../common/guards/public-read-limit.guard';
import { PagePlansService } from './page-plans.service';

@Controller('public/v1/gyms/:slug/plans')
@UseGuards(PublicReadLimitGuard)
export class PublicPlansController {
  constructor(
    private readonly organization: OrganizationClient,
    private readonly plans: PagePlansService,
  ) {}

  @Get()
  async list(@Param('slug') slug: string) {
    const gym = await this.organization.shownGym(slug);
    return this.plans.list(gym.tenantId, gym.activeBranchIds);
  }
}
