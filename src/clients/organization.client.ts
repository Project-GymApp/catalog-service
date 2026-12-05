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
import { BranchDto } from './dto/branch.dto';

/**
 * Organization's C5, to confirm a branch before a plan is offered there (FR-006,
 * research R-310). Forwards the staff member's session - the credential C5
 * accepts, and where Organization takes the gym from (001 C21). One attempt,
 * 2 s; no answer refuses the change rather than recording it unverified.
 * Called before any transaction opens (001 FR-242).
 */
@Injectable()
export class OrganizationClient {
  private readonly log = new Logger('organization');

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** True when the branch exists in the session's gym and is ACTIVE. */
  async isActiveBranch(branchId: string, sessionToken: string): Promise<boolean> {
    const base = this.config.get('ORGANIZATION_BASE_URL', { infer: true });
    let res: AxiosResponse<unknown>;
    try {
      res = await firstValueFrom(
        this.http.get(`${base}/internal/v1/branches/${encodeURIComponent(branchId)}`, {
          headers: { authorization: `Bearer ${sessionToken}`, traceparent: outboundTraceparent() },
          validateStatus: () => true,
          signal: AbortSignal.timeout(this.config.get('DEPENDENCY_TIMEOUT_MS', { infer: true })),
        }),
      );
    } catch (err) {
      this.log.warn('Organization unreachable', { detail: errorCode(err) });
      throw ApiError.dependencyUnavailable();
    }
    if (res.status === 404) return false;
    if (res.status < 200 || res.status >= 300) {
      this.log.warn('Organization refused the branch check', { detail: String(res.status) });
      throw ApiError.dependencyUnavailable();
    }
    // An answer that cannot be read is Organization failing (011 FR-015).
    try {
      return parseAs(BranchDto, res.data).status === 'ACTIVE';
    } catch {
      this.log.warn('Organization answered the branch check malformed');
      throw ApiError.dependencyUnavailable();
    }
  }
}
