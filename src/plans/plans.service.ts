import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { OrganizationClient } from '../clients/organization.client';
import { SchedulingClient } from '../clients/scheduling.client';
import { decodeCursor, encodeCursor, pgCode, pgConstraint } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import type { Session } from '../common/interfaces/session.interface';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OutboxService } from '../messaging/outbox.service';
import { Promotion } from '../promotions/entities/promotion.entity';
import { PromotionPlan } from '../promotions/entities/promotion-plan.entity';
import type { CreatePlanDto } from './dto/create-plan.dto';
import type { ListPlansDto } from './dto/list-plans.dto';
import type { UpdatePlanDto } from './dto/update-plan.dto';
import { PlanBranch } from './entities/plan-branch.entity';
import { PlanIncludedActivity } from './entities/plan-included-activity.entity';
import { Plan } from './entities/plan.entity';
import type { PlanView } from './interfaces/plan-view.interface';

const nameTaken = () => ApiError.conflict('name-taken', 'This gym already has a plan with that name');

/** The table checks `name_key = lower(btrim(name))`, so the key is computed by the same functions. */
const NAME_KEY = 'lower(btrim(CAST(:name AS text)))';

/**
 * Plans and where they are offered. Nothing here deletes:
 * archiving changes a status, and a branch no longer offering a plan is a row
 * switched off, as is an activity no longer included. Branches are confirmed
 * with Organization, and activities with Scheduling, before the transaction opens.
 */
@Injectable()
export class PlansService {
  constructor(
    private readonly organization: OrganizationClient,
    private readonly scheduling: SchedulingClient,
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
  ) {}

  async list(session: Session, q: ListPlansDto): Promise<{ items: PlanView[]; nextCursor: string | null }> {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    return this.transaction.run(session.tenantId, async (em) => {
      const query = em.createQueryBuilder(Plan, 'p').where('p.tenantId = :tenantId', { tenantId: session.tenantId });
      if (q.status) query.andWhere('p.status = :status', { status: q.status });
      if (q.branchId) {
        query.andWhere('EXISTS (SELECT 1 FROM plan_branches b WHERE b.plan_id = p.id AND b.branch_id = :branchId AND b.active)', {
          branchId: q.branchId,
        });
      }
      if (q.q) query.andWhere("p.nameKey LIKE '%' || :q || '%'", { q: escapeLike(q.q.trim().toLowerCase()) });
      if (after) query.andWhere('(p.nameKey, p.id) > (:afterKey, CAST(:afterId AS uuid))', { afterKey: after[0], afterId: after[1] });
      const rows = await query.orderBy('p.nameKey').addOrderBy('p.id').limit(limit + 1).getMany();
      const page = rows.slice(0, limit);
      const items = await this.withLinks(em, page);
      const last = page[page.length - 1];
      return { items, nextCursor: rows.length > limit && last ? encodeCursor(last.nameKey, last.id) : null };
    });
  }

  async get(session: Session, planId: string): Promise<PlanView> {
    return this.transaction.run(session.tenantId, async (em) => {
      const row = await this.find(em, planId);
      return (await this.withLinks(em, [row]))[0];
    });
  }

  async create(session: Session, dto: CreatePlanDto): Promise<PlanView> {
    const activityIds = dto.includedActivityIds ?? [];
    await this.confirmBranches(dto.branchIds, session);
    await this.confirmActivities(activityIds, session.tenantId);
    const id = randomUUID();
    try {
      return await this.transaction.run(session.tenantId, async (em) => {
        await em
          .createQueryBuilder()
          .insert()
          .into(Plan)
          .values({
            id,
            tenantId: session.tenantId,
            name: dto.name,
            nameKey: () => NAME_KEY,
            description: dto.description ?? null,
            durationValue: dto.durationValue,
            durationUnit: dto.durationUnit,
            basePrice: dto.basePrice,
          })
          .setParameter('name', dto.name)
          .execute();
        if (dto.branchIds.length) {
          await em.insert(PlanBranch, dto.branchIds.map((branchId) => ({ tenantId: session.tenantId, planId: id, branchId })));
        }
        if (activityIds.length) {
          await em.insert(PlanIncludedActivity, activityIds.map((activityId) => ({ tenantId: session.tenantId, planId: id, activityId })));
        }
        await this.outbox.announce(em, {
          tenantId: session.tenantId,
          eventType: 'catalog.plan.created',
          actorStaffId: session.staffId,
          payload: { planId: id, name: dto.name, basePrice: dto.basePrice },
        });
        return (await this.withLinks(em, [await this.find(em, id)]))[0];
      });
    } catch (err) {
      if (pgCode(err) === '23505' && pgConstraint(err) === 'plans_tenant_name') throw nameTaken();
      throw err;
    }
  }

  async update(session: Session, planId: string, version: number, dto: UpdatePlanDto): Promise<PlanView> {
    // Only branches and activities being added need confirming; that happens before any transaction.
    const current = await this.get(session, planId);
    if (current.version !== version) throw ApiError.preconditionFailed();
    const adding = (dto.branchIds ?? []).filter((b) => !current.branchIds.includes(b));
    await this.confirmBranches(adding, session);
    const including = (dto.includedActivityIds ?? []).filter((a) => !current.includedActivityIds.includes(a));
    await this.confirmActivities(including, session.tenantId);

    try {
      return await this.transaction.run(session.tenantId, async (em) => {
        const row = await this.find(em, planId, true);
        if (row.version !== version) throw ApiError.preconditionFailed();

        const changed: string[] = [];
        if (dto.name !== undefined && dto.name !== row.name) changed.push('name');
        if (dto.description !== undefined && dto.description !== row.description) changed.push('description');
        if ((dto.durationValue !== undefined && dto.durationValue !== row.durationValue) ||
            (dto.durationUnit !== undefined && dto.durationUnit !== row.durationUnit)) changed.push('duration');
        if (dto.basePrice !== undefined && dto.basePrice !== row.basePrice) changed.push('basePrice');

        if (dto.basePrice !== undefined && dto.basePrice < row.basePrice) {
          await assertAboveFixedDiscounts(em, planId, dto.basePrice);
        }

        if (dto.branchIds) {
          const removing = current.branchIds.filter((b) => !dto.branchIds!.includes(b));
          if (removing.length) {
            await em.update(PlanBranch, { planId, branchId: In(removing) }, { active: false, updatedAt: () => 'now()' });
          }
          if (adding.length) {
            await em
              .createQueryBuilder()
              .insert()
              .into(PlanBranch)
              .values(adding.map((branchId) => ({ tenantId: session.tenantId, planId, branchId, active: true, updatedAt: () => 'now()' })))
              .orUpdate(['active', 'updated_at'], ['plan_id', 'branch_id'])
              .execute();
          }
          if (removing.length || adding.length) changed.push('branches');
        }

        if (dto.includedActivityIds) {
          const dropping = current.includedActivityIds.filter((a) => !dto.includedActivityIds!.includes(a));
          if (dropping.length) {
            await em.update(PlanIncludedActivity, { planId, activityId: In(dropping) }, { active: false, updatedAt: () => 'now()' });
          }
          if (including.length) {
            await em
              .createQueryBuilder()
              .insert()
              .into(PlanIncludedActivity)
              .values(including.map((activityId) => ({ tenantId: session.tenantId, planId, activityId, active: true, updatedAt: () => 'now()' })))
              .orUpdate(['active', 'updated_at'], ['plan_id', 'activity_id'])
              .execute();
          }
          if (dropping.length || including.length) changed.push('includedActivities');
        }

        if (changed.length === 0) return (await this.withLinks(em, [row]))[0];

        const set: QueryDeepPartialEntity<Plan> = { version: () => 'version + 1', updatedAt: () => 'now()' };
        if (dto.name != null) Object.assign(set, { name: dto.name, nameKey: () => NAME_KEY });
        if (dto.description !== undefined) set.description = dto.description ?? null;
        if (dto.durationValue != null) set.durationValue = dto.durationValue;
        if (dto.durationUnit != null) set.durationUnit = dto.durationUnit;
        if (dto.basePrice != null) set.basePrice = dto.basePrice;
        await em
          .createQueryBuilder()
          .update(Plan)
          .set(set)
          .where('id = :planId AND version = :version', { planId, version })
          .setParameters(dto.name != null ? { name: dto.name } : {})
          .execute();
        await this.outbox.announce(em, {
          tenantId: session.tenantId,
          eventType: 'catalog.plan.updated',
          actorStaffId: session.staffId,
          payload: { planId, changedFields: changed },
        });
        return (await this.withLinks(em, [await this.find(em, planId)]))[0];
      });
    } catch (err) {
      if (pgCode(err) === '23505' && pgConstraint(err) === 'plans_tenant_name') throw nameTaken();
      throw err;
    }
  }

  /** Archive or reactivate. Idempotent: already in that state is an answer, not a change. */
  async setStatus(session: Session, planId: string, version: number, status: 'ACTIVE' | 'ARCHIVED'): Promise<PlanView> {
    return this.transaction.run(session.tenantId, async (em) => {
      const row = await this.find(em, planId, true);
      if (row.status === status) return (await this.withLinks(em, [row]))[0];
      if (row.version !== version) throw ApiError.preconditionFailed();
      await em.update(Plan, { id: planId }, { status, version: () => 'version + 1', updatedAt: () => 'now()' });
      await this.outbox.announce(em, {
        tenantId: session.tenantId,
        eventType: status === 'ARCHIVED' ? 'catalog.plan.archived' : 'catalog.plan.reactivated',
        actorStaffId: session.staffId,
        payload: { planId },
      });
      return (await this.withLinks(em, [await this.find(em, planId)]))[0];
    });
  }

  private async confirmBranches(branchIds: readonly string[], session: Session): Promise<void> {
    for (const branchId of branchIds) {
      if (!(await this.organization.isActiveBranch(branchId, session.token))) {
        throw ApiError.unprocessable('branch-not-active', 'A branch is unknown or not open');
      }
    }
  }

  private async confirmActivities(activityIds: readonly string[], tenantId: string): Promise<void> {
    for (const activityId of activityIds) {
      if (!(await this.scheduling.isActiveActivity(tenantId, activityId))) {
        throw ApiError.unprocessable('activity-not-active', 'An activity is unknown or archived', { activityId });
      }
    }
  }

  private async find(em: EntityManager, planId: string, lock = false): Promise<Plan> {
    const row = await em.findOne(Plan, { where: { id: planId }, lock: lock ? { mode: 'pessimistic_write' } : undefined });
    if (!row) throw ApiError.notFound();
    return row;
  }

  private async withLinks(em: EntityManager, rows: Plan[]): Promise<PlanView[]> {
    if (rows.length === 0) return [];
    const where = { planId: In(rows.map((r) => r.id)), active: true };
    const links = await em.find(PlanBranch, { where, order: { branchId: 'ASC' } });
    const activities = await em.find(PlanIncludedActivity, { where, order: { activityId: 'ASC' } });
    return rows.map((r) => ({
      planId: r.id,
      name: r.name,
      description: r.description,
      durationValue: r.durationValue,
      durationUnit: r.durationUnit,
      basePrice: r.basePrice,
      status: r.status,
      branchIds: links.filter((l) => l.planId === r.id).map((l) => l.branchId),
      includedActivityIds: activities.filter((a) => a.planId === r.id).map((a) => a.activityId),
      version: r.version,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }
}

/**
 * From the plan's side: a price may not drop below a fixed discount of a
 * promotion covering it that is scheduled or running.
 */
async function assertAboveFixedDiscounts(em: EntityManager, planId: string, price: number): Promise<void> {
  const below = await em
    .createQueryBuilder(Promotion, 'p')
    .innerJoin(PromotionPlan, 'pp', 'pp.promotionId = p.id AND pp.active')
    .where('pp.planId = :planId', { planId })
    .andWhere("p.discountType = 'FIXED'")
    .andWhere('p.discountValue > :price', { price })
    .andWhere('LEAST(p.endsAt, COALESCE(p.endedAt, p.endsAt)) > now()')
    .getExists();
  if (below) throw ApiError.conflict('below-promotion', 'A promotion on this plan discounts more than the new price');
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
