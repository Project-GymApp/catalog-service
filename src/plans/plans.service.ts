import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { decodeCursor, encodeCursor, pgCode, pgConstraint } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OrganizationClient } from '../clients/organization.client';
import { OutboxService } from '../messaging/outbox.service';
import type { Session } from '../common/interfaces/session.interface';
import type { CreatePlanDto } from './dto/create-plan.dto';
import type { ListPlansDto } from './dto/list-plans.dto';
import type { UpdatePlanDto } from './dto/update-plan.dto';
import type { PlanView } from './interfaces/plan-view.interface';

interface PlanRow {
  id: string;
  name: string;
  name_key: string;
  description: string | null;
  duration_value: number;
  duration_unit: string;
  base_price: string;
  status: 'ACTIVE' | 'ARCHIVED';
  version: number;
  created_at: Date;
  updated_at: Date;
}

const nameTaken = () => ApiError.conflict('name-taken', 'This gym already has a plan with that name');

/**
 * Plans and where they are offered (FR-001-FR-007). Nothing here deletes:
 * archiving changes a status, and a branch no longer offering a plan is a row
 * switched off (research R-302). Branches are confirmed with Organization
 * before the transaction opens (FR-006, 001 FR-242).
 */
@Injectable()
export class PlansService {
  constructor(
    private readonly organization: OrganizationClient,
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
  ) {}

  async list(session: Session, q: ListPlansDto): Promise<{ items: PlanView[]; nextCursor: string | null }> {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    return this.transaction.run(session.tenantId, async (em) => {
      const rows = await em.query<PlanRow[]>(
        `SELECT p.* FROM plans p
          WHERE p.tenant_id = $1
            AND ($2::text IS NULL OR p.status = $2)
            AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM plan_branches b WHERE b.plan_id = p.id AND b.branch_id = $3 AND b.active))
            AND ($4::text IS NULL OR p.name_key LIKE '%' || $4 || '%')
            AND ($5::text IS NULL OR (p.name_key, p.id) > ($5, $6::uuid))
          ORDER BY p.name_key, p.id LIMIT $7`,
        [session.tenantId, q.status ?? null, q.branchId ?? null, q.q ? escapeLike(q.q.trim().toLowerCase()) : null,
          after?.[0] ?? null, after?.[1] ?? null, limit + 1],
      );
      const page = rows.slice(0, limit);
      const items = await this.withBranches(em, page);
      const last = page[page.length - 1];
      return { items, nextCursor: rows.length > limit && last ? encodeCursor(last.name_key, last.id) : null };
    });
  }

  async get(session: Session, planId: string): Promise<PlanView> {
    return this.transaction.run(session.tenantId, async (em) => {
      const row = await this.find(em, planId);
      return (await this.withBranches(em, [row]))[0];
    });
  }

  async create(session: Session, dto: CreatePlanDto): Promise<PlanView> {
    await this.confirmBranches(dto.branchIds, session);
    const id = randomUUID();
    try {
      return await this.transaction.run(session.tenantId, async (em) => {
        await em.query(
          `INSERT INTO plans (id, tenant_id, name, name_key, description, duration_value, duration_unit, base_price)
           VALUES ($1, $2, $3::text, lower(btrim($3::text)), $4, $5, $6, $7)`,
          [id, session.tenantId, dto.name, dto.description ?? null, dto.durationValue, dto.durationUnit, dto.basePrice],
        );
        for (const branchId of dto.branchIds) {
          await em.query('INSERT INTO plan_branches (tenant_id, plan_id, branch_id) VALUES ($1, $2, $3)', [session.tenantId, id, branchId]);
        }
        await this.outbox.announce(em, {
          tenantId: session.tenantId,
          eventType: 'catalog.plan.created',
          actorStaffId: session.staffId,
          payload: { planId: id, name: dto.name, basePrice: dto.basePrice },
        });
        return (await this.withBranches(em, [await this.find(em, id)]))[0];
      });
    } catch (err) {
      if (pgCode(err) === '23505' && pgConstraint(err) === 'plans_tenant_name') throw nameTaken();
      throw err;
    }
  }

  async update(session: Session, planId: string, version: number, dto: UpdatePlanDto): Promise<PlanView> {
    // Only branches being added need confirming; that happens before any transaction.
    const current = await this.get(session, planId);
    if (current.version !== version) throw ApiError.preconditionFailed();
    const adding = (dto.branchIds ?? []).filter((b) => !current.branchIds.includes(b));
    await this.confirmBranches(adding, session);

    try {
      return await this.transaction.run(session.tenantId, async (em) => {
        const row = await this.find(em, planId, true);
        if (row.version !== version) throw ApiError.preconditionFailed();

        const changed: string[] = [];
        if (dto.name !== undefined && dto.name !== row.name) changed.push('name');
        if (dto.description !== undefined && dto.description !== row.description) changed.push('description');
        if ((dto.durationValue !== undefined && dto.durationValue !== row.duration_value) ||
            (dto.durationUnit !== undefined && dto.durationUnit !== row.duration_unit)) changed.push('duration');
        if (dto.basePrice !== undefined && dto.basePrice !== Number(row.base_price)) changed.push('basePrice');

        if (dto.basePrice !== undefined && dto.basePrice < Number(row.base_price)) {
          await assertAboveFixedDiscounts(em, planId, dto.basePrice);
        }

        if (dto.branchIds) {
          const removing = current.branchIds.filter((b) => !dto.branchIds!.includes(b));
          for (const b of removing) {
            await em.query('UPDATE plan_branches SET active = false, updated_at = now() WHERE plan_id = $1 AND branch_id = $2', [planId, b]);
          }
          for (const b of adding) {
            await em.query(
              `INSERT INTO plan_branches (tenant_id, plan_id, branch_id) VALUES ($1, $2, $3)
               ON CONFLICT (plan_id, branch_id) DO UPDATE SET active = true, updated_at = now()`,
              [session.tenantId, planId, b],
            );
          }
          if (removing.length || adding.length) changed.push('branches');
        }

        if (changed.length === 0) return (await this.withBranches(em, [row]))[0];

        await em.query(
          `UPDATE plans SET name = COALESCE($2::text, name), name_key = lower(btrim(COALESCE($2::text, name))),
                  description = CASE WHEN $3::boolean THEN $4::text ELSE description END,
                  duration_value = COALESCE($5, duration_value), duration_unit = COALESCE($6, duration_unit),
                  base_price = COALESCE($7, base_price), version = version + 1, updated_at = now()
            WHERE id = $1 AND version = $8`,
          [planId, dto.name ?? null, dto.description !== undefined, dto.description ?? null, dto.durationValue ?? null,
            dto.durationUnit ?? null, dto.basePrice ?? null, version],
        );
        await this.outbox.announce(em, {
          tenantId: session.tenantId,
          eventType: 'catalog.plan.updated',
          actorStaffId: session.staffId,
          payload: { planId, changedFields: changed },
        });
        return (await this.withBranches(em, [await this.find(em, planId)]))[0];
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
      if (row.status === status) return (await this.withBranches(em, [row]))[0];
      if (row.version !== version) throw ApiError.preconditionFailed();
      await em.query('UPDATE plans SET status = $2, version = version + 1, updated_at = now() WHERE id = $1', [planId, status]);
      await this.outbox.announce(em, {
        tenantId: session.tenantId,
        eventType: status === 'ARCHIVED' ? 'catalog.plan.archived' : 'catalog.plan.reactivated',
        actorStaffId: session.staffId,
        payload: { planId },
      });
      return (await this.withBranches(em, [await this.find(em, planId)]))[0];
    });
  }

  private async confirmBranches(branchIds: readonly string[], session: Session): Promise<void> {
    for (const branchId of branchIds) {
      if (!(await this.organization.isActiveBranch(branchId, session.token))) {
        throw ApiError.unprocessable('branch-not-active', 'A branch is unknown or not open');
      }
    }
  }

  private async find(em: EntityManager, planId: string, lock = false): Promise<PlanRow> {
    const rows = await em.query<PlanRow[]>(`SELECT * FROM plans WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [planId]);
    if (!rows[0]) throw ApiError.notFound();
    return rows[0];
  }

  private async withBranches(em: EntityManager, rows: PlanRow[]): Promise<PlanView[]> {
    if (rows.length === 0) return [];
    const links = await em.query<{ plan_id: string; branch_id: string }[]>(
      'SELECT plan_id, branch_id FROM plan_branches WHERE plan_id = ANY($1) AND active ORDER BY branch_id',
      [rows.map((r) => r.id)],
    );
    return rows.map((r) => ({
      planId: r.id,
      name: r.name,
      description: r.description,
      durationValue: r.duration_value,
      durationUnit: r.duration_unit,
      basePrice: Number(r.base_price),
      status: r.status,
      branchIds: links.filter((l) => l.plan_id === r.id).map((l) => l.branch_id),
      version: r.version,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    }));
  }
}

/**
 * FR-010 from the plan's side: a price may not drop below a fixed discount of a
 * promotion covering it that is scheduled or running.
 */
export async function assertAboveFixedDiscounts(em: EntityManager, planId: string, price: number): Promise<void> {
  const rows = await em.query(
    `SELECT 1 FROM promotions p JOIN promotion_plans pp ON pp.promotion_id = p.id AND pp.active
      WHERE pp.plan_id = $1 AND p.discount_type = 'FIXED' AND p.discount_value > $2
        AND LEAST(p.ends_at, COALESCE(p.ended_at, p.ends_at)) > now()
      LIMIT 1`,
    [planId, price],
  );
  if (rows.length) throw ApiError.conflict('below-promotion', 'A promotion on this plan discounts more than the new price');
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
