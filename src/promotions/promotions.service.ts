import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type EntityManager, In, IsNull, Not } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { decodeCursor, encodeCursor, pgCode, pgConstraint } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import type { Session } from '../common/interfaces/session.interface';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OutboxService } from '../messaging/outbox.service';
import { Plan } from '../plans/entities/plan.entity';
import type { CreatePromotionDto } from './dto/create-promotion.dto';
import type { ListPromotionsDto } from './dto/list-promotions.dto';
import type { UpdatePromotionDto } from './dto/update-promotion.dto';
import { PromotionPlan } from './entities/promotion-plan.entity';
import { PromotionSchedule } from './entities/promotion-schedule.entity';
import { Promotion } from './entities/promotion.entity';
import type { PromotionState } from './interfaces/promotion-state.interface';
import type { PromotionView } from './interfaces/promotion-view.interface';

/** A row's window end: its planned end, or when it was ended early. */
const effectiveEnd = (r: Promotion): Date => (r.endedAt && r.endedAt < r.endsAt ? r.endedAt : r.endsAt);

function stateOf(r: Promotion, now = new Date()): PromotionState {
  if (now < r.startsAt && !r.endedAt) return 'scheduled';
  return now < effectiveEnd(r) && now >= r.startsAt ? 'running' : 'finished';
}

/** The same windows as stateOf, as conditions on alias p. */
const STATE_WHERE: Record<PromotionState, string> = {
  scheduled: 'p.startsAt > now() AND p.endedAt IS NULL',
  running: 'p.startsAt <= now() AND LEAST(p.endsAt, COALESCE(p.endedAt, p.endsAt)) > now()',
  finished: 'LEAST(p.endsAt, COALESCE(p.endedAt, p.endsAt)) <= now()',
};

/** The table checks `code_key = upper(btrim(code))`, so the key is computed by the same functions. */
const CODE_KEY = 'upper(btrim(CAST(:code AS text)))';

const overlaps = () => ApiError.conflict('code-overlaps', 'Another promotion uses this code in an overlapping window');

/**
 * Promotions reached by a code (FR-008-FR-013, Clarification Q1). Changed freely
 * until they start; then only ended early. Never deleted. The database refuses
 * two overlapping windows with one code (research R-304); the price floor is
 * checked here (R-312). Window changes rewrite the schedule the scheduler
 * announces from (R-306).
 */
@Injectable()
export class PromotionsService {
  constructor(
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
  ) {}

  async list(session: Session, q: ListPromotionsDto): Promise<{ items: PromotionView[]; nextCursor: string | null }> {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    return this.transaction.run(session.tenantId, async (em) => {
      const query = em.createQueryBuilder(Promotion, 'p').where('p.tenantId = :tenantId', { tenantId: session.tenantId });
      if (q.state) query.andWhere(STATE_WHERE[q.state]);
      if (q.planId) {
        query.andWhere('EXISTS (SELECT 1 FROM promotion_plans pp WHERE pp.promotion_id = p.id AND pp.plan_id = :planId AND pp.active)', {
          planId: q.planId,
        });
      }
      if (after) {
        query.andWhere('(p.startsAt, p.id) < (CAST(:afterAt AS timestamptz), CAST(:afterId AS uuid))', { afterAt: after[0], afterId: after[1] });
      }
      const rows = await query.orderBy('p.startsAt', 'DESC').addOrderBy('p.id', 'DESC').limit(limit + 1).getMany();
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: await this.views(em, page),
        nextCursor: rows.length > limit && last ? encodeCursor(last.startsAt.toISOString(), last.id) : null,
      };
    });
  }

  /** Scheduled and running promotions on a plan, with code and requirement (FR-013). */
  async forPlan(session: Session, planId: string): Promise<PromotionView[]> {
    return this.transaction.run(session.tenantId, async (em) => {
      if (!(await em.existsBy(Plan, { id: planId }))) throw ApiError.notFound();
      const rows = await em
        .createQueryBuilder(Promotion, 'p')
        .innerJoin(PromotionPlan, 'pp', 'pp.promotionId = p.id AND pp.active')
        .where('pp.planId = :planId', { planId })
        .andWhere('LEAST(p.endsAt, COALESCE(p.endedAt, p.endsAt)) > now()')
        .orderBy('p.startsAt')
        .addOrderBy('p.codeKey')
        .getMany();
      return this.views(em, rows);
    });
  }

  async get(session: Session, id: string): Promise<PromotionView> {
    return this.transaction.run(session.tenantId, async (em) => (await this.views(em, [await this.find(em, id)]))[0]);
  }

  async create(session: Session, dto: CreatePromotionDto): Promise<PromotionView> {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (!(startsAt < endsAt)) throw ApiError.badRequest(['startsAt', 'endsAt']);
    if (dto.discountType === 'PERCENTAGE' && dto.discountValue > 100) throw belowPrice();
    const id = randomUUID();
    const tenantId = session.tenantId;
    try {
      return await this.transaction.run(tenantId, async (em) => {
        await assertPlansCovered(em, dto.planIds, dto.discountType, dto.discountValue);
        await lockCode(em, tenantId, dto.code);
        await em
          .createQueryBuilder()
          .insert()
          .into(Promotion)
          .values({
            id,
            tenantId,
            name: dto.name,
            code: dto.code,
            codeKey: () => CODE_KEY,
            requirement: dto.requirement ?? null,
            discountType: dto.discountType,
            discountValue: dto.discountValue,
            startsAt,
            endsAt,
          })
          .setParameter('code', dto.code)
          .execute();
        await em.insert(PromotionPlan, dto.planIds.map((planId) => ({ tenantId, promotionId: id, planId })));
        await em.insert(PromotionSchedule, [
          { promotionId: id, kind: 'START', tenantId, dueAt: startsAt },
          { promotionId: id, kind: 'END', tenantId, dueAt: endsAt },
        ]);
        return (await this.views(em, [await this.find(em, id)]))[0];
      });
    } catch (err) {
      if (pgCode(err) === '23P01' && pgConstraint(err) === 'promotions_code_window') throw overlaps();
      throw err;
    }
  }

  async update(session: Session, id: string, version: number, dto: UpdatePromotionDto): Promise<PromotionView> {
    const tenantId = session.tenantId;
    try {
      return await this.transaction.run(tenantId, async (em) => {
        const row = await this.find(em, id, true);
        if (row.version !== version) throw ApiError.preconditionFailed();
        if (stateOf(row) !== 'scheduled') throw ApiError.conflict('already-started', 'A promotion cannot change once it has started');

        const startsAt = dto.startsAt ? new Date(dto.startsAt) : row.startsAt;
        const endsAt = dto.endsAt ? new Date(dto.endsAt) : row.endsAt;
        if (!(startsAt < endsAt)) throw ApiError.badRequest(['startsAt', 'endsAt']);
        const type = dto.discountType ?? row.discountType;
        const value = dto.discountValue ?? row.discountValue;
        if (type === 'PERCENTAGE' && value > 100) throw belowPrice();

        const planIds = dto.planIds ?? (await this.planIdsOf(em, id));
        await assertPlansCovered(em, planIds, type, value);
        await lockCode(em, tenantId, dto.code ?? row.code);

        const set: QueryDeepPartialEntity<Promotion> = {
          discountType: type,
          discountValue: value,
          startsAt,
          endsAt,
          version: () => 'version + 1',
          updatedAt: () => 'now()',
        };
        if (dto.name != null) set.name = dto.name;
        if (dto.code != null) Object.assign(set, { code: dto.code, codeKey: () => CODE_KEY });
        if (dto.requirement !== undefined) set.requirement = dto.requirement ?? null;
        await em
          .createQueryBuilder()
          .update(Promotion)
          .set(set)
          .where('id = :id', { id })
          .setParameters(dto.code != null ? { code: dto.code } : {})
          .execute();
        if (dto.planIds) {
          await em.update(PromotionPlan, { promotionId: id, planId: Not(In(planIds)) }, { active: false });
          await em
            .createQueryBuilder()
            .insert()
            .into(PromotionPlan)
            .values(planIds.map((planId) => ({ tenantId, promotionId: id, planId, active: true })))
            .orUpdate(['active'], ['promotion_id', 'plan_id'])
            .execute();
        }
        await em.update(PromotionSchedule, { promotionId: id, kind: 'START', announcedAt: IsNull() }, { dueAt: startsAt });
        await em.update(PromotionSchedule, { promotionId: id, kind: 'END', announcedAt: IsNull() }, { dueAt: endsAt });
        return (await this.views(em, [await this.find(em, id)]))[0];
      });
    } catch (err) {
      if (pgCode(err) === '23P01' && pgConstraint(err) === 'promotions_code_window') throw overlaps();
      throw err;
    }
  }

  /**
   * Ends a running promotion now, or cancels a scheduled one (its window becomes
   * empty and it never runs). The end is announced in this transaction, by the
   * staff member, and the scheduler will not announce it again (FR-011, FR-020).
   */
  async end(session: Session, id: string, version: number): Promise<PromotionView> {
    return this.transaction.run(session.tenantId, async (em) => {
      const row = await this.find(em, id, true);
      if (row.version !== version) throw ApiError.preconditionFailed();
      const state = stateOf(row);
      if (state === 'finished') throw ApiError.conflict('already-finished', 'This promotion has already finished');
      const endedAt = state === 'scheduled' ? row.startsAt : new Date();
      await em.update(Promotion, { id }, { endedAt, version: () => 'version + 1', updatedAt: () => 'now()' });
      // Never started: nothing to announce as started. Ended: announced now, once.
      await em.update(
        PromotionSchedule,
        { promotionId: id, announcedAt: IsNull(), ...(state === 'scheduled' ? {} : { kind: 'END' as const }) },
        { announcedAt: () => 'now()' },
      );
      await this.outbox.announce(em, { tenantId: session.tenantId, eventType: 'catalog.promotion.ended', actorStaffId: session.staffId, payload: { promotionId: id } });
      return (await this.views(em, [await this.find(em, id)]))[0];
    });
  }

  private async find(em: EntityManager, id: string, lock = false): Promise<Promotion> {
    const row = await em.findOne(Promotion, { where: { id }, lock: lock ? { mode: 'pessimistic_write' } : undefined });
    if (!row) throw ApiError.notFound();
    return row;
  }

  private async planIdsOf(em: EntityManager, id: string): Promise<string[]> {
    return (await em.find(PromotionPlan, { where: { promotionId: id, active: true } })).map((r) => r.planId);
  }

  private async views(em: EntityManager, rows: Promotion[]): Promise<PromotionView[]> {
    if (!rows.length) return [];
    const links = await em.find(PromotionPlan, { where: { promotionId: In(rows.map((r) => r.id)), active: true }, order: { planId: 'ASC' } });
    return rows.map((r) => ({
      promotionId: r.id,
      name: r.name,
      code: r.code,
      requirement: r.requirement,
      discountType: r.discountType,
      discountValue: r.discountValue,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
      state: stateOf(r),
      planIds: links.filter((l) => l.promotionId === r.id).map((l) => l.planId),
      version: r.version,
    }));
  }
}

const belowPrice = () => ApiError.conflict('below-price', 'The discount would take a price below zero');

/** Every plan exists in this gym; a fixed discount is no larger than any covered plan's price (FR-010). */
async function assertPlansCovered(em: EntityManager, planIds: readonly string[], type: string, value: number): Promise<void> {
  const plans = await em.find(Plan, { select: { id: true, basePrice: true }, where: { id: In([...planIds]) } });
  if (plans.length !== planIds.length) throw ApiError.unprocessable('unknown-plan', 'A plan is unknown');
  if (type === 'FIXED' && plans.some((p) => value > p.basePrice)) throw belowPrice();
}

/**
 * Two transactions writing one code with overlapping windows at once would each
 * wait on the other's uncommitted row in the exclusion constraint and deadlock
 * (40P01). Taking the code's lock first makes the second wait for the first to
 * commit, so the constraint answers it 23P01 - code-overlaps - as R-304 intends.
 * Raw SQL: an advisory lock has no ORM form.
 */
async function lockCode(em: EntityManager, tenantId: string, code: string): Promise<void> {
  await em.query("SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || upper(btrim($2)), 0))", [tenantId, code]);
}
