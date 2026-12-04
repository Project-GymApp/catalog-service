import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag, ifMatch } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { CreatePlanDto } from './dto/create-plan.dto';
import { ListPlansDto } from './dto/list-plans.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';
import type { PlanView } from './interfaces/plan-view.interface';
import { PlansService } from './plans.service';

/** contracts/staff-api.md - plans. The gym is always the session's. */
@Controller('api/v1/plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @RequiresPermission('plans.read')
  list(@Query() q: ListPlansDto, @Req() req: AuthenticatedRequest) {
    return this.plans.list(req.auth, q);
  }

  @Get(':id')
  @RequiresPermission('plans.read')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.plans.get(req.auth, id));
  }

  @Post()
  @RequiresPermission('plans.write')
  async create(@Body() dto: CreatePlanDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.plans.create(req.auth, dto));
  }

  @Patch(':id')
  @RequiresPermission('plans.write')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlanDto,
    @Headers('if-match') match: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.plans.update(req.auth, id, ifMatch(match), dto));
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequiresPermission('plans.write')
  async archive(@Param('id', ParseUUIDPipe) id: string, @Headers('if-match') match: string | undefined, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.plans.setStatus(req.auth, id, ifMatch(match), 'ARCHIVED'));
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequiresPermission('plans.write')
  async reactivate(@Param('id', ParseUUIDPipe) id: string, @Headers('if-match') match: string | undefined, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.plans.setStatus(req.auth, id, ifMatch(match), 'ACTIVE'));
  }
}

function tagged(res: Response, plan: PlanView): PlanView {
  res.setHeader('ETag', etag(plan.version));
  return plan;
}
