import { Injectable } from '@nestjs/common';
import { IsNull, Raw } from 'typeorm';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OutboxService } from '../messaging/outbox.service';
import { Logger, errorCode } from '../observability/logging';
import { Metrics } from '../observability/metrics';
import { PromotionSchedule } from './entities/promotion-schedule.entity';
import { Promotion } from './entities/promotion.entity';

const BATCH = 100;

@Injectable()
export class PromotionScheduler {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly log = new Logger('scheduler');

  constructor(
    private readonly metrics: Metrics,
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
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
      const rows = await this.transaction.system((em) =>
        em
          .createQueryBuilder(PromotionSchedule, 's')
          .where('s.announcedAt IS NULL AND s.dueAt <= now()')
          .orderBy('s.dueAt')
          .limit(BATCH)
          .setLock('pessimistic_write')
          .setOnLocked('skip_locked')
          .getMany(),
      );
      for (const due of rows) await this.announceOne(due);
    } catch (err) {
      this.log.warn('scheduler pass failed', { detail: errorCode(err) });
    } finally {
      this.running = false;
    }
  }

  private async announceOne(due: PromotionSchedule): Promise<void> {
    await this.transaction.run(due.tenantId, async (em) => {
      const claim = await em.update(
        PromotionSchedule,
        { promotionId: due.promotionId, kind: due.kind, announcedAt: IsNull(), dueAt: Raw((at) => `${at} <= now()`) },
        { announcedAt: () => 'now()' },
      );
      if (claim.affected !== 1) return;
      const promotion = await em.findOne(Promotion, { select: { name: true, createdAt: true }, where: { id: due.promotionId } });
      const occurredAt = promotion && promotion.createdAt > due.dueAt ? promotion.createdAt : due.dueAt;
      await this.outbox.announce(em, {
        tenantId: due.tenantId,
        eventType: due.kind === 'START' ? 'catalog.promotion.started' : 'catalog.promotion.ended',
        actorStaffId: null,
        occurredAt,
        payload: due.kind === 'START' ? { promotionId: due.promotionId, name: promotion?.name ?? null } : { promotionId: due.promotionId },
      });
    });
    this.metrics.windowAnnounced(due.kind);
  }
}
