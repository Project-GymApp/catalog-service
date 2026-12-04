import { Injectable } from '@nestjs/common';
import { asSystem, withTenant } from '../database/db';
import { OutboxService } from '../messaging/outbox.service';
import { Logger, errorCode } from '../observability/logging';
import { Metrics } from '../observability/metrics';

/**
 * Announces promotions' starts and ends when they happen (FR-020, research
 * R-306). Due rows are found across gyms in the untenanted schedule; each is
 * then claimed and announced inside its own gym's scope, in one transaction:
 * the claim (`announced_at`) and the outbox row commit together, and a row
 * already claimed - by an early end or another instance - is skipped. So each
 * start and end is announced exactly once.
 */
const BATCH = 100;

interface Due {
  promotion_id: string;
  kind: 'START' | 'END';
  tenant_id: string;
  due_at: Date;
}

@Injectable()
export class PromotionScheduler {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly log = new Logger('scheduler');

  constructor(
    private readonly metrics: Metrics,
    private readonly outbox: OutboxService,
  ) {}

  start(intervalMs: number): void {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const { rows } = await asSystem((tx) =>
        tx.query<Due>(
          `SELECT promotion_id, kind, tenant_id, due_at FROM promotion_schedule
            WHERE announced_at IS NULL AND due_at <= now() ORDER BY due_at LIMIT $1`,
          [BATCH],
        ),
      );
      for (const due of rows) await this.announceOne(due);
    } catch (err) {
      this.log.warn('scheduler pass failed', { detail: errorCode(err) });
    } finally {
      this.running = false;
    }
  }

  private async announceOne(due: Due): Promise<void> {
    await withTenant(due.tenant_id, async (tx) => {
      const claimed = await tx.query(
        `UPDATE promotion_schedule SET announced_at = now()
          WHERE promotion_id = $1 AND kind = $2 AND announced_at IS NULL AND due_at <= now()`,
        [due.promotion_id, due.kind],
      );
      if (claimed.rowCount !== 1) return;
      // The window's own moment - but never before the promotion existed: one
      // created with a window already open started when it was created.
      const { rows } = await tx.query<{ name: string; occurred_at: Date }>(
        'SELECT name, GREATEST($2::timestamptz, created_at) AS occurred_at FROM promotions WHERE id = $1',
        [due.promotion_id, due.due_at],
      );
      await this.outbox.announce(tx, {
        tenantId: due.tenant_id,
        eventType: due.kind === 'START' ? 'catalog.promotion.started' : 'catalog.promotion.ended',
        actorStaffId: null,
        // Dated when the window opened or closed, not when this pass noticed:
        // a promotion ended early before its start was announced still reads
        // started-then-ended in every trail.
        occurredAt: rows[0]?.occurred_at ?? due.due_at,
        payload: due.kind === 'START' ? { promotionId: due.promotion_id, name: rows[0]?.name ?? null } : { promotionId: due.promotion_id },
      });
    });
    this.metrics.windowAnnounced(due.kind);
  }
}
