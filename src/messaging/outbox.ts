import { randomUUID } from 'node:crypto';
import type { Tx } from '../database/db';
import { outboundTraceparent } from '../observability/correlation';

/**
 * Writes an event into `outbox` inside the caller's transaction, so it exists
 * exactly when the change does (FR-019, research R-307). The row holds 001's
 * whole envelope; absent values are JSON null, never "" (the defect 006 found
 * in 002 and 003).
 */
export type CatalogEvent =
  | 'catalog.plan.created'
  | 'catalog.plan.updated'
  | 'catalog.plan.archived'
  | 'catalog.plan.reactivated'
  | 'catalog.promotion.started'
  | 'catalog.promotion.ended';

export interface Announcement {
  readonly tenantId: string;
  readonly eventType: CatalogEvent;
  /** The acting staff member; null for the scheduler (a SYSTEM action). */
  readonly actorStaffId: string | null;
  readonly payload: Record<string, unknown>;
  /** When it happened, if not now - a promotion's window opened or closed at its own time (001 events.md, occurredAt). */
  readonly occurredAt?: Date;
}

export async function announce(tx: Tx, a: Announcement): Promise<string> {
  const eventId = randomUUID();
  const occurredAt = a.occurredAt ?? new Date();
  const envelope = {
    eventId,
    eventType: a.eventType,
    eventVersion: 1,
    tenantId: a.tenantId,
    occurredAt: occurredAt.toISOString(),
    actorType: a.actorStaffId ? 'STAFF' : 'SYSTEM',
    actorStaffId: a.actorStaffId,
    traceparent: outboundTraceparent(),
    payload: a.payload,
  };
  await tx.query('INSERT INTO outbox (id, tenant_id, event_type, payload, occurred_at) VALUES ($1, $2, $3, $4, $5)', [
    eventId,
    a.tenantId,
    a.eventType,
    JSON.stringify(envelope),
    occurredAt,
  ]);
  return eventId;
}
