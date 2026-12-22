import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AxiosResponse } from 'axios';
import type { ClassConstructor } from 'class-transformer';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../common/errors/api-error';
import { parseAs } from '../common/validation/parse-as';
import type { AppConfig } from '../config/app-config';
import { outboundTraceparent } from '../observability/correlation';
import { Logger, errorCode } from '../observability/logging';
import { Metrics } from '../observability/metrics';
import { BranchDto } from './dto/branch.dto';
import { BranchPageDto } from './dto/branch-page.dto';
import { ShownGymDto } from './dto/shown-gym.dto';
import { ServiceTokenClient } from './service-token.client';

const SLUG = /^[a-z0-9-]{1,40}$/i;

@Injectable()
export class OrganizationClient {
  private readonly log = new Logger('organization');

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly tokens: ServiceTokenClient,
    private readonly metrics: Metrics,
  ) {}

  async isActiveBranch(branchId: string, sessionToken: string): Promise<boolean> {
    const branch = await this.read(BranchDto, `/internal/v1/branches/${encodeURIComponent(branchId)}`, sessionToken);
    return branch?.status === 'ACTIVE';
  }

  async shownGym(slug: string): Promise<ShownGymDto> {
    const gym = SLUG.test(slug)
      ? await this.read(ShownGymDto, `/internal/v1/tenants/by-slug/${slug}/page`, await this.tokens.token('organization'))
      : null;
    if (!gym) throw new ApiError(404, 'page-not-found', 'Page not found');
    return gym;
  }

  async activeBranchIds(tenantId: string): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | null | undefined;
    do {
      const query = new URLSearchParams({ limit: '200', ...(cursor ? { cursor } : {}) });
      const page = await this.read(BranchPageDto, `/internal/v1/branches?${query}`, await this.tokens.token('organization'), {
        'X-Virtue-Tenant-Id': tenantId,
      });
      if (!page) throw ApiError.dependencyUnavailable();
      ids.push(...page.items.filter((b) => b.status === 'ACTIVE').map((b) => b.branchId));
      cursor = page.nextCursor;
    } while (cursor);
    return ids;
  }

  private async read<T extends object>(dto: ClassConstructor<T>, path: string, token: string, headers: Record<string, string> = {}): Promise<T | null> {
    const base = this.config.get('ORGANIZATION_BASE_URL', { infer: true });
    let res: AxiosResponse<unknown>;
    try {
      res = await firstValueFrom(
        this.http.get(`${base}${path}`, {
          headers: { ...headers, authorization: `Bearer ${token}`, traceparent: outboundTraceparent() },
          validateStatus: () => true,
          signal: AbortSignal.timeout(this.config.get('DEPENDENCY_TIMEOUT_MS', { infer: true })),
        }),
      );
    } catch (err) {
      this.metrics.call('organization', 'unavailable');
      this.log.warn('Organization unreachable', { detail: errorCode(err) });
      throw ApiError.dependencyUnavailable();
    }
    if (res.status === 404) {
      this.metrics.call('organization', 'refused');
      return null;
    }
    try {
      if (res.status !== 200) throw new Error(String(res.status));
      const body = parseAs(dto, res.data);
      this.metrics.call('organization', 'ok');
      return body;
    } catch (err) {
      this.metrics.call('organization', 'unavailable');
      this.log.warn('Organization refused or garbled its answer', { detail: res.status === 200 ? errorCode(err) : String(res.status) });
      throw ApiError.dependencyUnavailable();
    }
  }
}
