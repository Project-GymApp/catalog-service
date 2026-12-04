import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { TenantTransaction } from '../database/tenant-transaction.service';

/**
 * Ready when this service's own database answers and no promotion start or end
 * is more than 10 minutes overdue for announcing (research R-306): a stuck
 * scheduler shows here long before SC-007 is missed. Organization and the broker
 * are not part of readiness. A failure carries no detail.
 */
const OVERDUE = "interval '10 minutes'";
// Raw SQL (R-705): one EXISTS answered straight from the table, the cheapest
// question readiness can ask.

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly indicator: HealthIndicatorService,
    private readonly transaction: TenantTransaction,
  ) {}

  async isHealthy(key: string) {
    const check = this.indicator.check(key);
    try {
      const rows = await this.transaction.system((em) =>
        em.query<{ overdue: boolean }[]>(
          `SELECT EXISTS (SELECT 1 FROM promotion_schedule
                           WHERE announced_at IS NULL AND due_at < now() - ${OVERDUE}) AS overdue`,
        ),
      );
      return rows[0].overdue ? check.down() : check.up();
    } catch {
      return check.down();
    }
  }
}
