import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag, ifMatch } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { ListPromotionsDto } from './dto/list-promotions.dto';
import { UpdatePromotionDto } from './dto/update-promotion.dto';
import type { PromotionView } from './interfaces/promotion-view.interface';
import { PromotionsService } from './promotions.service';

/** contracts/staff-api.md - promotions, and a plan's promotions. */
@Controller('api/v1')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get('plans/:id/promotions')
  @RequiresPermission('promotions.read')
  forPlan(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.promotions.forPlan(req.auth, id).then((items) => ({ items }));
  }

  @Get('promotions')
  @RequiresPermission('promotions.read')
  list(@Query() q: ListPromotionsDto, @Req() req: AuthenticatedRequest) {
    return this.promotions.list(req.auth, q);
  }

  @Get('promotions/:id')
  @RequiresPermission('promotions.read')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.promotions.get(req.auth, id));
  }

  @Post('promotions')
  @RequiresPermission('promotions.write')
  async create(@Body() dto: CreatePromotionDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.promotions.create(req.auth, dto));
  }

  @Patch('promotions/:id')
  @RequiresPermission('promotions.write')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePromotionDto,
    @Headers('if-match') match: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.promotions.update(req.auth, id, ifMatch(match), dto));
  }

  @Post('promotions/:id/end')
  @HttpCode(200)
  @RequiresPermission('promotions.write')
  async end(@Param('id', ParseUUIDPipe) id: string, @Headers('if-match') match: string | undefined, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.promotions.end(req.auth, id, ifMatch(match)));
  }
}

function tagged(res: Response, p: PromotionView): PromotionView {
  res.setHeader('ETag', etag(p.version));
  return p;
}
