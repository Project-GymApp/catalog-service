import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** FR-009, research R-304: a code never overlaps itself - enforced by the database, under concurrency too. */
const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

describe('codes (US5)', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('refuses one code in overlapping windows, ignoring case and spaces; allows it again later', async () => {
    const plan = await gym.plan();
    await gym.promotion([plan.planId], { code: 'DICIEMBRE', startsAt: at(1), endsAt: at(10) });
    const clash = await gym.call('POST', '/api/v1/promotions', {
      name: 'x', code: ' diciembre ', discountType: 'PERCENTAGE', discountValue: 5, startsAt: at(5), endsAt: at(20), planIds: [plan.planId],
    });
    expect([clash.status, clash.body.type]).toEqual([409, expect.stringMatching(/code-overlaps$/)]);
    // Back to back is not an overlap: windows are [start, end).
    await gym.promotion([plan.planId], { code: 'Diciembre', startsAt: at(10), endsAt: at(20) });
  });

  it('another gym may use the same code at the same time', async () => {
    const other = await Gym.open(service);
    const mine = await gym.plan();
    const theirs = await other.plan();
    await gym.promotion([mine.planId], { code: 'AMIGO10', startsAt: at(1), endsAt: at(5) });
    await other.promotion([theirs.planId], { code: 'AMIGO10', startsAt: at(1), endsAt: at(5) });
  });

  it('of two concurrent creates with one code and overlapping windows, exactly one succeeds', async () => {
    const plan = await gym.plan();
    const body = { name: 'x', code: 'RACE-1', discountType: 'PERCENTAGE', discountValue: 5, startsAt: at(1), endsAt: at(2), planIds: [plan.planId] };
    const results = await Promise.all(Array.from({ length: 5 }, () => gym.call('POST', '/api/v1/promotions', body)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it('ending a promotion early frees its code for the rest of the window', async () => {
    const plan = await gym.plan();
    const first = await gym.promotion([plan.planId], { code: 'FLASH', startsAt: at(-1), endsAt: at(10) });
    await gym.call('POST', `/api/v1/promotions/${first.promotionId}/end`, undefined, { 'If-Match': '"1"' });
    await gym.promotion([plan.planId], { code: 'FLASH', startsAt: at(1), endsAt: at(5) });
  });
});
