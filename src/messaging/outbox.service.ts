import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Outbox } from './entities/outbox.entity';
import { outboundTraceparent } from '../observability/correlation';
import type { Announcement } from './interfaces/announcement.interface';

/**
 * Writes an event into `outbox` inside the caller's transaction, so it exists
 * exactly when the change does (FR-019, research R-307). The row holds 001's
 * whole envelope; absent values are JSON null, never "" (the defect 006 found
 * in 002 and 003).
 */
@Injectable()
export class OutboxService {
  async announce(em: EntityManager, a: Announcement): Promise<string> {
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
    await em.insert(Outbox, { id: eventId, tenantId: a.tenantId, eventType: a.eventType, payload: envelope, occurredAt });
    return eventId;
  }
}
