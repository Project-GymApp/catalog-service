import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsISO8601, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { decodeCursor, encodeCursor } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import { withTenant } from '../database/db';
import { Metrics } from '../observability/metrics';
import { RequiresServiceScope } from '../common/decorators/requires-service-scope.decorator';
import type { ServiceRequest } from '../common/interfaces/service-request.interface';

export class TermsQueryDto {
  @IsUUID() branchId!: string;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/(Z|[+-]\d{2}:\d{2})$/) at?: string;
  @IsOptional() @IsString() @Matches(/^\s*[A-Za-z0-9-]{1,40}\s*$/) code?: string;
}

export class BranchPlansQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,300}$/) cursor?: string;
}

interface PlanRow {
  id: string;
  name: string;
  name_key: string;
  description: string | null;
  duration_value: number;
  duration_unit: string;
  base_price: string;
  status: string;
}

const invalidCode = () => ApiError.unprocessable('invalid-code', 'The code is not valid for this plan at this time');

/**
 * C8 and C9 (contracts/purchasable-terms.md), for Membership & Billing, behind
 * C21 service tokens. C8 hands out everything a sale must keep in one answer;
 * a code that does not apply is refused with one answer whatever the reason
 * (research R-308), so the front desk knows at once and nobody learns why.
 */
@Controller('internal/v1')
export class PurchasableController {
  constructor(private readonly metrics: Metrics) {}

  @Get('plans/:planId/purchasable-terms')
  @RequiresServiceScope('catalog:purchasable-terms')
  async terms(@Param('planId', ParseUUIDPipe) planId: string, @Query() q: TermsQueryDto, @Req() req: ServiceRequest) {
    const at = q.at ? new Date(q.at) : new Date();
    const code = q.code?.trim().toUpperCase();
    try {
      return await withTenant(req.tenantId!, async (tx) => {
        const plan = (await tx.query<PlanRow>('SELECT * FROM plans WHERE id = $1', [planId])).rows[0];
        if (!plan) throw ApiError.notFound();
        if (plan.status !== 'ACTIVE') throw ApiError.conflict('plan-archived', 'This plan is archived and cannot be bought');
        const branches = (await tx.query<{ branch_id: string }>(
          'SELECT branch_id FROM plan_branches WHERE plan_id = $1 AND active ORDER BY branch_id', [planId])).rows.map((r) => r.branch_id);
        if (!branches.includes(q.branchId.toLowerCase())) throw ApiError.conflict('not-offered-here', 'This plan is not offered at this branch');

        let promotion = null;
        if (code !== undefined) {
          const { rows } = await tx.query<{ id: string; name: string; code: string; requirement: string | null; discount_type: string; discount_value: string }>(
            `SELECT p.id, p.name, p.code, p.requirement, p.discount_type, p.discount_value
               FROM promotions p JOIN promotion_plans pp ON pp.promotion_id = p.id AND pp.active AND pp.plan_id = $1
              WHERE p.code_key = $2 AND p.starts_at <= $3 AND LEAST(p.ends_at, COALESCE(p.ended_at, p.ends_at)) > $3`,
            [planId, code, at],
          );
          const p = rows[0];
          if (!p) throw invalidCode();
          promotion = {
            promotionId: p.id,
            name: p.name,
            code: p.code,
            requirement: p.requirement,
            discountType: p.discount_type,
            discountValue: Number(p.discount_value),
          };
        }
        this.metrics.purchasableTerms('ok');
        return {
          planId: plan.id,
          name: plan.name,
          description: plan.description,
          durationValue: plan.duration_value,
          durationUnit: plan.duration_unit,
          basePrice: Number(plan.base_price),
          offeredBranchIds: branches,
          promotion,
        };
      });
    } catch (err) {
      if (err instanceof ApiError) this.metrics.purchasableTerms(err.slug as 'not-found' | 'plan-archived' | 'not-offered-here' | 'invalid-code');
      throw err;
    }
  }

  @Get('branches/:branchId/plans')
  @RequiresServiceScope('catalog:branch-plans')
  async branchPlans(@Param('branchId', ParseUUIDPipe) branchId: string, @Query() q: BranchPlansQueryDto, @Req() req: ServiceRequest) {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    const { rows } = await withTenant(req.tenantId!, (tx) =>
      tx.query<PlanRow>(
        `SELECT p.* FROM plans p JOIN plan_branches b ON b.plan_id = p.id AND b.active AND b.branch_id = $1
          WHERE p.status = 'ACTIVE' AND ($2::text IS NULL OR (p.name_key, p.id) > ($2, $3::uuid))
          ORDER BY p.name_key, p.id LIMIT $4`,
        [branchId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
      ),
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((p) => ({ planId: p.id, name: p.name, basePrice: Number(p.base_price), durationValue: p.duration_value, durationUnit: p.duration_unit })),
      nextCursor: rows.length > limit && last ? encodeCursor(last.name_key, last.id) : null,
    };
  }
}
