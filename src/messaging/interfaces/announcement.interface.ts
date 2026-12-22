import type { CatalogEvent } from './catalog-event.interface';

export interface Announcement {
  readonly tenantId: string;
  readonly eventType: CatalogEvent;
  readonly actorStaffId: string | null;
  readonly payload: Record<string, unknown>;
  readonly occurredAt?: Date;
}
