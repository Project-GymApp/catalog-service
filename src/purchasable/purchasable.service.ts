import { Injectable } from '@nestjs/common';
import { decodeCursor, encodeCursor } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { Metrics } from '../observability/metrics';
import { PlanBranch } from '../plans/entities/plan-branch.entity';
import { PlanIncludedActivity } from '../plans/entities/plan-included-activity.entity';
import { Plan } from '../plans/entities/plan.entity';
import { PromotionPlan } from '../promotions/entities/promotion-plan.entity';
import { Promotion } from '../promotions/entities/promotion.entity';
import type { BranchPlansQueryDto } from './dto/branch-plans-query.dto';
import type { TermsQueryDto } from './dto/terms-query.dto';

const invalidCode = () => ApiError.unprocessable('invalid-code', 'The code is not valid for this plan at this time');

/**
 * The sale terms hand out everything a sale must keep in one answer; a code that does not
 * apply is refused with one answer whatever the reason, so the
 * front desk knows at once and nobody learns why. The branch offer lists what a branch sells.
 */
@Injectable()
export class PurchasableService {
  constructor(
    private readonly metrics: Metrics,
    private readonly transaction: TenantTransaction,
  ) {}

  async terms(tenantId: string, planId: string, q: TermsQueryDto) {
    const at = q.at ? new Date(q.at) : new Date();
    const code = q.code?.trim().toUpperCase();
    try {
      return await this.transaction.run(tenantId, async (em) => {
        const plan = await em.findOneBy(Plan, { id: planId });
        if (!plan) throw ApiError.notFound();
        if (plan.status !== 'ACTIVE') throw ApiError.conflict('plan-archived', 'This plan is archived and cannot be bought');
        const branches = (await em.find(PlanBranch, { where: { planId, active: true }, order: { branchId: 'ASC' } })).map((b) => b.branchId);
        if (!branches.includes(q.branchId.toLowerCase())) throw ApiError.conflict('not-offered-here', 'This plan is not offered at this branch');

        const activities = await em.find(PlanIncludedActivity, { where: { planId, active: true }, order: { activityId: 'ASC' } });

        let promotion = null;
        if (code !== undefined) {
          const p = await em
            .createQueryBuilder(Promotion, 'p')
            .innerJoin(PromotionPlan, 'pp', 'pp.promotionId = p.id AND pp.active AND pp.planId = :planId', { planId })
            .where('p.codeKey = :code AND p.startsAt <= :at AND LEAST(p.endsAt, COALESCE(p.endedAt, p.endsAt)) > :at', { code, at })
            .getOne();
          if (!p) throw invalidCode();
          promotion = {
            promotionId: p.id,
            name: p.name,
            code: p.code,
            requirement: p.requirement,
            discountType: p.discountType,
            discountValue: p.discountValue,
          };
        }
        this.metrics.purchasableTerms('ok');
        return {
          planId: plan.id,
          name: plan.name,
          description: plan.description,
          durationValue: plan.durationValue,
          durationUnit: plan.durationUnit,
          basePrice: plan.basePrice,
          offeredBranchIds: branches,
          includedActivityIds: activities.map((a) => a.activityId),
          promotion,
        };
      });
    } catch (err) {
      if (err instanceof ApiError) this.metrics.purchasableTerms(err.slug as 'not-found' | 'plan-archived' | 'not-offered-here' | 'invalid-code');
      throw err;
    }
  }

  async branchPlans(tenantId: string, branchId: string, q: BranchPlansQueryDto) {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    const rows = await this.transaction.run(tenantId, (em) => {
      const query = em
        .createQueryBuilder(Plan, 'p')
        .innerJoin(PlanBranch, 'b', 'b.planId = p.id AND b.active AND b.branchId = :branchId', { branchId })
        .where("p.status = 'ACTIVE'");
      if (after) query.andWhere('(p.nameKey, p.id) > (:afterKey, CAST(:afterId AS uuid))', { afterKey: after[0], afterId: after[1] });
      return query.orderBy('p.nameKey').addOrderBy('p.id').limit(limit + 1).getMany();
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((p) => ({ planId: p.id, name: p.name, basePrice: p.basePrice, durationValue: p.durationValue, durationUnit: p.durationUnit })),
      nextCursor: rows.length > limit && last ? encodeCursor(last.nameKey, last.id) : null,
    };
  }
}
