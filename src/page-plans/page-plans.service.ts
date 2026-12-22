import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { PlanBranch } from '../plans/entities/plan-branch.entity';
import { Plan } from '../plans/entities/plan.entity';
import type { PagePlan } from './interfaces/page-plan.interface';

@Injectable()
export class PagePlansService {
  constructor(private readonly transaction: TenantTransaction) {}

  async list(tenantId: string, openBranchIds: string[]): Promise<{ items: PagePlan[] }> {
    const { plans, offered } = await this.transaction.run(tenantId, async (em) => ({
      plans: await em.find(Plan, { where: { status: 'ACTIVE', shownOnPage: true }, order: { basePrice: 'ASC', nameKey: 'ASC' } }),
      offered: await em.find(PlanBranch, { where: { active: true, branchId: In(openBranchIds) }, order: { branchId: 'ASC' } }),
    }));
    const branches = new Map<string, string[]>();
    for (const b of offered) branches.set(b.planId, [...(branches.get(b.planId) ?? []), b.branchId]);
    return {
      items: plans.flatMap((p) => {
        const branchIds = branches.get(p.id);
        return branchIds
          ? [{ planId: p.id, name: p.name, description: p.description, durationValue: p.durationValue, durationUnit: p.durationUnit, basePrice: p.basePrice, branchIds }]
          : [];
      }),
    };
  }
}
