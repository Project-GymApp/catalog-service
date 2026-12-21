import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AxiosResponse } from 'axios';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../common/errors/api-error';
import { parseAs } from '../common/validation/parse-as';
import type { AppConfig } from '../config/app-config';
import { outboundTraceparent } from '../observability/correlation';
import { Logger, errorCode } from '../observability/logging';
import { Metrics } from '../observability/metrics';
import { ActivityDto } from './dto/activity.dto';
import { ServiceTokenClient } from './service-token.client';

/**
 * C34: whether an activity a plan names is one of the gym's and open. Service token, the gym in
 * `X-Virtue-Tenant-Id`. One attempt; no answer refuses the plan write (`503`), never records it unchecked.
 * Called before any transaction opens.
 */
@Injectable()
export class SchedulingClient {
  private readonly log = new Logger('scheduling');

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly tokens: ServiceTokenClient,
    private readonly metrics: Metrics,
  ) {}

  /** True when the activity is the gym's and ACTIVE; false when unknown, another gym's or archived. */
  async isActiveActivity(tenantId: string, activityId: string): Promise<boolean> {
    const base = this.config.get('SCHEDULING_BASE_URL', { infer: true });
    let res: AxiosResponse<unknown>;
    try {
      res = await firstValueFrom(
        this.http.get(`${base}/internal/v1/activities/${encodeURIComponent(activityId)}`, {
          headers: { authorization: `Bearer ${await this.tokens.token('scheduling')}`, 'X-Virtue-Tenant-Id': tenantId, traceparent: outboundTraceparent() },
          validateStatus: () => true,
          signal: AbortSignal.timeout(this.config.get('DEPENDENCY_TIMEOUT_MS', { infer: true })),
        }),
      );
    } catch (err) {
      if (err instanceof ApiError) throw err; // no service token: Auth is down
      this.metrics.call('scheduling', 'unavailable');
      this.log.warn('Scheduling unreachable', { detail: errorCode(err) });
      throw ApiError.dependencyUnavailable();
    }
    if (res.status === 404) {
      this.metrics.call('scheduling', 'refused');
      return false;
    }
    try {
      if (res.status !== 200) throw new Error(String(res.status));
      const ok = parseAs(ActivityDto, res.data).status === 'ACTIVE';
      this.metrics.call('scheduling', ok ? 'ok' : 'refused');
      return ok;
    } catch (err) {
      this.metrics.call('scheduling', 'unavailable');
      this.log.warn('Scheduling refused or garbled the activity check', { detail: errorCode(err) });
      throw ApiError.dependencyUnavailable();
    }
  }
}
