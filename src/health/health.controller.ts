import { Controller, Get, Header, Injectable } from '@nestjs/common';
import { HealthCheck, HealthCheckService, HealthIndicatorService, type HealthCheckResult } from '@nestjs/terminus';
import { asSystem } from '../database/db';
import { Metrics } from '../observability/metrics';

/**
 * Ready when this service's own database answers and no promotion start or end
 * is more than 10 minutes overdue for announcing (research R-306): a stuck
 * scheduler shows here long before SC-007 is missed. Organization and the broker
 * are not part of readiness. A failure carries no detail.
 */
const OVERDUE = "interval '10 minutes'";

@Injectable()
export class DatabaseHealthIndicator {
  constructor(private readonly indicator: HealthIndicatorService) {}

  async isHealthy(key: string) {
    const check = this.indicator.check(key);
    try {
      const { rows } = await asSystem((tx) =>
        tx.query<{ overdue: boolean }>(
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

@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
    private readonly metrics: Metrics,
  ) {}

  @Get('health/live')
  @HealthCheck()
  live(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }

  @Get('health/ready')
  @HealthCheck()
  ready(): Promise<HealthCheckResult> {
    return this.health.check([() => this.database.isHealthy('database')]);
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  scrape(): Promise<string> {
    return this.metrics.scrape();
  }
}
