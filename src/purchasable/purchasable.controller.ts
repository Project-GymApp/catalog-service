import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { RequiresServiceScope } from '../common/decorators/requires-service-scope.decorator';
import type { ServiceRequest } from '../common/interfaces/service-request.interface';
import { BranchPlansQueryDto } from './dto/branch-plans-query.dto';
import { TermsQueryDto } from './dto/terms-query.dto';
import { PurchasableService } from './purchasable.service';

/** C8 and C9 (contracts/purchasable-terms.md), for Membership & Billing, behind C21 service tokens. */
@Controller('internal/v1')
export class PurchasableController {
  constructor(private readonly purchasable: PurchasableService) {}

  @Get('plans/:planId/purchasable-terms')
  @RequiresServiceScope('catalog:purchasable-terms')
  terms(@Param('planId', ParseUUIDPipe) planId: string, @Query() q: TermsQueryDto, @Req() req: ServiceRequest) {
    return this.purchasable.terms(req.tenantId!, planId, q);
  }

  @Get('branches/:branchId/plans')
  @RequiresServiceScope('catalog:branch-plans')
  branchPlans(@Param('branchId', ParseUUIDPipe) branchId: string, @Query() q: BranchPlansQueryDto, @Req() req: ServiceRequest) {
    return this.purchasable.branchPlans(req.tenantId!, branchId, q);
  }
}
