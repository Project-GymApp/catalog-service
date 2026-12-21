import { randomUUID } from 'node:crypto';
import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** 014 US6: a plan names the activities it includes, each checked with Scheduling (C34). */
describe('a plan\'s included activities', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  const change = (planId: string, version: number, body: unknown) => gym.call('PATCH', `/api/v1/plans/${planId}`, body, { 'If-Match': `"${version}"` });
  const input = (includedActivityIds: string[]) => ({ name: `Plan ${randomUUID().slice(0, 8)}`, durationValue: 1, durationUnit: 'MONTH', basePrice: 1000, branchIds: [gym.branch()], includedActivityIds });

  it('keeps them, answers them on every read, and a plan without any answers none', async () => {
    const [a, b] = [gym.activity(), gym.activity()];
    const plan = await gym.plan({ includedActivityIds: [a, b] });
    expect(plan.includedActivityIds).toEqual([a, b].sort());
    expect((await gym.call('GET', `/api/v1/plans/${plan.planId}`)).body.includedActivityIds).toEqual([a, b].sort());
    expect((await gym.plan()).includedActivityIds).toEqual([]);
  });

  it("refuses an archived, an unknown and another gym's activity, naming the id, and writes nothing", async () => {
    const other = await Gym.open(service);
    const plan = await gym.plan();
    for (const bad of [gym.activity('ARCHIVED'), randomUUID(), other.activity()]) {
      const created = await gym.call('POST', '/api/v1/plans', input([gym.activity(), bad]));
      expect([created.status, created.body.type, created.body.activityId]).toEqual([422, expect.stringMatching(/activity-not-active$/), bad]);
      expect((await change(plan.planId, 1, { includedActivityIds: [bad] })).status).toBe(422);
    }
    expect((await gym.call('GET', `/api/v1/plans/${plan.planId}`)).body).toMatchObject({ version: 1, includedActivityIds: [] });
  });

  it('switches a removed activity off, never deletes it, and announces what changed', async () => {
    const [kept, dropped] = [gym.activity(), gym.activity()];
    const plan = await gym.plan({ includedActivityIds: [kept, dropped] });
    // One archived since stays: only additions are checked.
    service.scheduling.archive(kept);
    const res = await change(plan.planId, 1, { includedActivityIds: [kept] });
    expect([res.status, res.body.includedActivityIds]).toEqual([200, [kept]]);
    expect(await asOwner('SELECT activity_id, active FROM plan_included_activities WHERE plan_id = $1 ORDER BY active', [plan.planId])).toEqual([
      { activity_id: dropped, active: false },
      { activity_id: kept, active: true },
    ]);
    const [event] = await asOwner("SELECT payload FROM outbox WHERE event_type = 'catalog.plan.updated' AND tenant_id = $1 ORDER BY occurred_at DESC LIMIT 1", [gym.tenantId]);
    expect(JSON.stringify(event)).toContain('includedActivities');

    const back = await change(plan.planId, 2, { includedActivityIds: [kept, dropped] });
    expect(back.body.includedActivityIds).toEqual([kept, dropped].sort());
  });

  it('refuses the write with 503 while Scheduling is down; a change that adds none still passes', async () => {
    const plan = await gym.plan({ includedActivityIds: [gym.activity()] });
    const more = gym.activity();
    await service.scheduling.down();
    try {
      const res = await change(plan.planId, 1, { includedActivityIds: [...plan.includedActivityIds, more] });
      expect([res.status, res.body.type]).toEqual([503, expect.stringMatching(/dependency-unavailable$/)]);
      expect((await change(plan.planId, 1, { basePrice: 130000 })).status).toBe(200);
    } finally {
      await service.scheduling.up();
    }
  });
});
