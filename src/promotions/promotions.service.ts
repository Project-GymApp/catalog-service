import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { decodeCursor, encodeCursor, pgCode, pgConstraint } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import { type Tx, withTenant } from '../database/db';
import { announce } from '../messaging/outbox';
import type { Session } from '../common/interfaces/session.interface';
import type { CreatePromotionDto, ListPromotionsDto, UpdatePromotionDto } from './dto/promotion.dto';

export type PromotionState = 'scheduled' | 'running' | 'finished';

export interface PromotionView {
  promotionId: string;
  name: string;
  code: string;
  requirement: string | null;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  startsAt: string;
  endsAt: string;
  endedAt: string | null;
  state: PromotionState;
  planIds: string[];
  version: number;
}

interface Row {
  id: string;
  name: string;
  code: string;
  requirement: string | null;
  discount_type: 'PERCENTAGE' | 'FIXED';
  discount_value: string;
  starts_at: Date;
  ends_at: Date;
  ended_at: Date | null;
  version: number;
}

/** A row's window end: its planned end, or when it was ended early. */
export const effectiveEnd = (r: { ends_at: Date; ended_at: Date | null }): Date =>
  r.ended_at && r.ended_at < r.ends_at ? r.ended_at : r.ends_at;

export function stateOf(r: Row, now = new Date()): PromotionState {
  if (now < r.starts_at && !r.ended_at) return 'scheduled';
  return now < effectiveEnd(r) && now >= r.starts_at ? 'running' : 'finished';
}

const STATE_SQL: Record<PromotionState, string> = {
  scheduled: 'p.starts_at > now() AND p.ended_at IS NULL',
  running: 'p.starts_at <= now() AND LEAST(p.ends_at, COALESCE(p.ended_at, p.ends_at)) > now()',
  finished: 'LEAST(p.ends_at, COALESCE(p.ended_at, p.ends_at)) <= now()',
};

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
  async list(session: Session, q: ListPromotionsDto): Promise<{ items: PromotionView[]; nextCursor: string | null }> {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    return withTenant(session.tenantId, async (tx) => {
      const { rows } = await tx.query<Row>(
        `SELECT p.* FROM promotions p
          WHERE p.tenant_id = $1
            ${q.state ? `AND ${STATE_SQL[q.state]}` : ''}
            AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM promotion_plans pp WHERE pp.promotion_id = p.id AND pp.plan_id = $2 AND pp.active))
            AND ($3::text IS NULL OR (p.starts_at, p.id) < ($3::timestamptz, $4::uuid))
          ORDER BY p.starts_at DESC, p.id DESC LIMIT $5`,
        [session.tenantId, q.planId ?? null, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
      );
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: await this.views(tx, page),
        nextCursor: rows.length > limit && last ? encodeCursor(last.starts_at.toISOString(), last.id) : null,
      };
    });
  }

  /** Scheduled and running promotions on a plan, with code and requirement (FR-013). */
  async forPlan(session: Session, planId: string): Promise<PromotionView[]> {
    return withTenant(session.tenantId, async (tx) => {
      const plan = await tx.query('SELECT 1 FROM plans WHERE id = $1', [planId]);
      if (!plan.rows.length) throw ApiError.notFound();
      const { rows } = await tx.query<Row>(
        `SELECT p.* FROM promotions p JOIN promotion_plans pp ON pp.promotion_id = p.id AND pp.active
          WHERE pp.plan_id = $1 AND LEAST(p.ends_at, COALESCE(p.ended_at, p.ends_at)) > now()
          ORDER BY p.starts_at, p.code_key`,
        [planId],
      );
      return this.views(tx, rows);
    });
  }

  async get(session: Session, id: string): Promise<PromotionView> {
    return withTenant(session.tenantId, async (tx) => (await this.views(tx, [await this.find(tx, id)]))[0]);
  }

  async create(session: Session, dto: CreatePromotionDto): Promise<PromotionView> {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (!(startsAt < endsAt)) throw ApiError.badRequest(['startsAt', 'endsAt']);
    if (dto.discountType === 'PERCENTAGE' && dto.discountValue > 100) throw belowPrice();
    const id = randomUUID();
    try {
      return await withTenant(session.tenantId, async (tx) => {
        await assertPlansCovered(tx, dto.planIds, dto.discountType, dto.discountValue);
        await tx.query(
          `INSERT INTO promotions (id, tenant_id, name, code, code_key, requirement, discount_type, discount_value, starts_at, ends_at)
           VALUES ($1, $2, $3, $4::text, upper(btrim($4::text)), $5, $6, $7, $8, $9)`,
          [id, session.tenantId, dto.name, dto.code, dto.requirement ?? null, dto.discountType, dto.discountValue, startsAt, endsAt],
        );
        for (const planId of dto.planIds) {
          await tx.query('INSERT INTO promotion_plans (tenant_id, promotion_id, plan_id) VALUES ($1, $2, $3)', [session.tenantId, id, planId]);
        }
        await tx.query(
          `INSERT INTO promotion_schedule (promotion_id, kind, tenant_id, due_at) VALUES ($1, 'START', $2, $3), ($1, 'END', $2, $4)`,
          [id, session.tenantId, startsAt, endsAt],
        );
        return (await this.views(tx, [await this.find(tx, id)]))[0];
      });
    } catch (err) {
      if (pgCode(err) === '23P01' && pgConstraint(err) === 'promotions_code_window') throw overlaps();
      throw err;
    }
  }

  async update(session: Session, id: string, version: number, dto: UpdatePromotionDto): Promise<PromotionView> {
    try {
      return await withTenant(session.tenantId, async (tx) => {
        const row = await this.find(tx, id, true);
        if (row.version !== version) throw ApiError.preconditionFailed();
        if (stateOf(row) !== 'scheduled') throw ApiError.conflict('already-started', 'A promotion cannot change once it has started');

        const startsAt = dto.startsAt ? new Date(dto.startsAt) : row.starts_at;
        const endsAt = dto.endsAt ? new Date(dto.endsAt) : row.ends_at;
        if (!(startsAt < endsAt)) throw ApiError.badRequest(['startsAt', 'endsAt']);
        const type = dto.discountType ?? row.discount_type;
        const value = dto.discountValue ?? Number(row.discount_value);
        if (type === 'PERCENTAGE' && value > 100) throw belowPrice();

        const planIds = dto.planIds ?? (await this.planIdsOf(tx, id));
        await assertPlansCovered(tx, planIds, type, value);

        await tx.query(
          `UPDATE promotions SET name = COALESCE($2::text, name), code = COALESCE($3::text, code), code_key = upper(btrim(COALESCE($3::text, code))),
                  requirement = CASE WHEN $4::boolean THEN $5::text ELSE requirement END,
                  discount_type = $6, discount_value = $7, starts_at = $8, ends_at = $9,
                  version = version + 1, updated_at = now()
            WHERE id = $1`,
          [id, dto.name ?? null, dto.code ?? null, dto.requirement !== undefined, dto.requirement ?? null, type, value, startsAt, endsAt],
        );
        if (dto.planIds) {
          await tx.query('UPDATE promotion_plans SET active = false WHERE promotion_id = $1 AND NOT (plan_id = ANY($2))', [id, planIds]);
          for (const planId of planIds) {
            await tx.query(
              `INSERT INTO promotion_plans (tenant_id, promotion_id, plan_id) VALUES ($1, $2, $3)
               ON CONFLICT (promotion_id, plan_id) DO UPDATE SET active = true`,
              [session.tenantId, id, planId],
            );
          }
        }
        await tx.query(
          `UPDATE promotion_schedule SET due_at = CASE kind WHEN 'START' THEN $2::timestamptz ELSE $3::timestamptz END
            WHERE promotion_id = $1 AND announced_at IS NULL`,
          [id, startsAt, endsAt],
        );
        return (await this.views(tx, [await this.find(tx, id)]))[0];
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
    return withTenant(session.tenantId, async (tx) => {
      const row = await this.find(tx, id, true);
      if (row.version !== version) throw ApiError.preconditionFailed();
      const state = stateOf(row);
      if (state === 'finished') throw ApiError.conflict('already-finished', 'This promotion has already finished');
      const endedAt = state === 'scheduled' ? row.starts_at : new Date();
      await tx.query('UPDATE promotions SET ended_at = $2, version = version + 1, updated_at = now() WHERE id = $1', [id, endedAt]);
      // Never started: nothing to announce as started. Ended: announced now, once.
      await tx.query(
        `UPDATE promotion_schedule SET announced_at = now() WHERE promotion_id = $1 AND announced_at IS NULL AND (kind = 'END' OR $2::boolean)`,
        [id, state === 'scheduled'],
      );
      await announce(tx, { tenantId: session.tenantId, eventType: 'catalog.promotion.ended', actorStaffId: session.staffId, payload: { promotionId: id } });
      return (await this.views(tx, [await this.find(tx, id)]))[0];
    });
  }

  private async find(tx: Tx, id: string, lock = false): Promise<Row> {
    const { rows } = await tx.query<Row>(`SELECT * FROM promotions WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
    if (!rows[0]) throw ApiError.notFound();
    return rows[0];
  }

  private async planIdsOf(tx: Tx, id: string): Promise<string[]> {
    const { rows } = await tx.query<{ plan_id: string }>('SELECT plan_id FROM promotion_plans WHERE promotion_id = $1 AND active', [id]);
    return rows.map((r) => r.plan_id);
  }

  private async views(tx: Tx, rows: Row[]): Promise<PromotionView[]> {
    if (!rows.length) return [];
    const { rows: links } = await tx.query<{ promotion_id: string; plan_id: string }>(
      'SELECT promotion_id, plan_id FROM promotion_plans WHERE promotion_id = ANY($1) AND active ORDER BY plan_id',
      [rows.map((r) => r.id)],
    );
    return rows.map((r) => ({
      promotionId: r.id,
      name: r.name,
      code: r.code,
      requirement: r.requirement,
      discountType: r.discount_type,
      discountValue: Number(r.discount_value),
      startsAt: r.starts_at.toISOString(),
      endsAt: r.ends_at.toISOString(),
      endedAt: r.ended_at?.toISOString() ?? null,
      state: stateOf(r),
      planIds: links.filter((l) => l.promotion_id === r.id).map((l) => l.plan_id),
      version: r.version,
    }));
  }
}

const belowPrice = () => ApiError.conflict('below-price', 'The discount would take a price below zero');

/** Every plan exists in this gym; a fixed discount is no larger than any covered plan's price (FR-010). */
async function assertPlansCovered(tx: Tx, planIds: readonly string[], type: string, value: number): Promise<void> {
  const { rows } = await tx.query<{ id: string; base_price: string }>('SELECT id, base_price FROM plans WHERE id = ANY($1)', [planIds]);
  if (rows.length !== planIds.length) throw ApiError.unprocessable('unknown-plan', 'A plan is unknown');
  if (type === 'FIXED' && rows.some((p) => value > Number(p.base_price))) throw belowPrice();
}
