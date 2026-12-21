import { randomUUID } from 'node:crypto';
import type { RunningService } from './service';
import { ALL_PERMS } from './tokens';

/** A gym with an owner's session, open branches at the Organization stand-in, and shortcuts. */
export class Gym {
  readonly tenantId = randomUUID();
  readonly staffId = randomUUID();
  token = '';

  private constructor(private readonly service: RunningService) {}

  static async open(service: RunningService, perms: string[] = ALL_PERMS): Promise<Gym> {
    const gym = new Gym(service);
    gym.token = await service.issuer.session(gym.tenantId, perms, gym.staffId);
    return gym;
  }

  branch(status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE'): string {
    return this.service.organization.branch(this.tenantId, status);
  }

  activity(status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE'): string {
    return this.service.scheduling.activity(this.tenantId, status);
  }

  call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    return this.service.call(method, path, this.token, body, headers);
  }

  /** Creates a plan, asserting 201; returns its view. */
  async plan(overrides: Record<string, unknown> = {}) {
    const res = await this.call('POST', '/api/v1/plans', {
      name: `Plan ${randomUUID().slice(0, 8)}`,
      durationValue: 1,
      durationUnit: 'MONTH',
      basePrice: 120000,
      branchIds: [this.branch()],
      ...overrides,
    });
    if (res.status !== 201) throw new Error(`plan not created: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body as { planId: string; branchIds: string[]; includedActivityIds: string[]; version: number; name: string; basePrice: number };
  }

  /** Creates a promotion running now unless told otherwise; returns its view. */
  async promotion(planIds: string[], overrides: Record<string, unknown> = {}) {
    const res = await this.call('POST', '/api/v1/promotions', {
      name: 'Promo',
      code: `C${randomUUID().replace(/-/g, '').slice(0, 10)}`,
      discountType: 'PERCENTAGE',
      discountValue: 10,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3_600_000).toISOString(),
      planIds,
      ...overrides,
    });
    if (res.status !== 201) throw new Error(`promotion not created: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body as { promotionId: string; code: string; version: number; state: string };
  }

  /** Sale terms as Membership & Billing would ask for them. */
  async terms(planId: string, query: Record<string, string>, scope?: string) {
    const token = await this.service.issuer.service(scope ? { scope } : {});
    const qs = new URLSearchParams(query).toString();
    return this.service.call('GET', `/internal/v1/plans/${planId}/purchasable-terms?${qs}`, token, undefined, { 'X-Virtue-Tenant-Id': this.tenantId });
  }

  async branchPlans(branchId: string, qs = '') {
    const token = await this.service.issuer.service();
    return this.service.call('GET', `/internal/v1/branches/${branchId}/plans${qs}`, token, undefined, { 'X-Virtue-Tenant-Id': this.tenantId });
  }
}
