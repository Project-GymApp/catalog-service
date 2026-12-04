import type { CatalogEvent } from './catalog-event.interface';

export interface Announcement {
  readonly tenantId: string;
  readonly eventType: CatalogEvent;
  /** The acting staff member; null for the scheduler (a SYSTEM action). */
  readonly actorStaffId: string | null;
  readonly payload: Record<string, unknown>;
  /** When it happened, if not now - a promotion's window opened or closed at its own time (001 events.md, occurredAt). */
  readonly occurredAt?: Date;
}
