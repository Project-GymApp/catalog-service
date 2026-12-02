import { outbox } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';
import { settle, waitFor } from '../support/wait';

/** User Story 6, FR-020, SC-007, research R-306: starts and ends announced once, as the system. */
const at = (s: number) => new Date(Date.now() + s * 1000).toISOString();
const windows = (events: Awaited<ReturnType<typeof outbox>>, promotionId: string) =>
  events.filter((e) => e.eventType.startsWith('catalog.promotion.') && e.payload.promotionId === promotionId);

describe('promotion scheduler (US6)', () => {
  it('announces a start and an end once each, as SYSTEM, even with two instances running', async () => {
    const [one, two] = await Promise.all([RunningService.start(), RunningService.start()]);
    try {
      const gym = await Gym.open(one);
      const plan = await gym.plan();
      const promo = await gym.promotion([plan.planId], { name: 'Relámpago', startsAt: at(2), endsAt: at(4) });

      const both = await waitFor(async () => {
        const w = windows(await outbox(gym.tenantId), promo.promotionId);
        return w.length >= 2 ? w : undefined;
      }, 20_000, 250);
      await settle(1500);
      const final = windows(await outbox(gym.tenantId), promo.promotionId);
      expect(final.map((e) => e.eventType)).toEqual(['catalog.promotion.started', 'catalog.promotion.ended']);
      expect(final.every((e) => e.actorType === 'SYSTEM' && e.actorStaffId === null)).toBe(true);
      expect(both![0].payload).toEqual({ promotionId: promo.promotionId, name: 'Relámpago' });
      // Dated at the window's own start and end, not at announcement.
      const created = (await gym.call('GET', `/api/v1/promotions/${promo.promotionId}`)).body;
      expect(final.map((e) => e.occurredAt)).toEqual([created.startsAt, created.endsAt]);
    } finally {
      await Promise.all([one.stop(), two.stop()]);
    }
  });

  it('does not announce again the end of a promotion ended early, nor the start of one cancelled', async () => {
    const service = await RunningService.start();
    try {
      const gym = await Gym.open(service);
      const plan = await gym.plan();
      const running = await gym.promotion([plan.planId], { startsAt: at(-10), endsAt: at(3) });
      await waitFor(async () => windows(await outbox(gym.tenantId), running.promotionId).length === 1, 10_000, 200);
      await gym.call('POST', `/api/v1/promotions/${running.promotionId}/end`, undefined, { 'If-Match': '"1"' });

      const scheduled = await gym.promotion([plan.planId], { startsAt: at(2), endsAt: at(4) });
      await gym.call('POST', `/api/v1/promotions/${scheduled.promotionId}/end`, undefined, { 'If-Match': '"1"' });

      await settle(6000);
      const events = await outbox(gym.tenantId);
      expect(windows(events, running.promotionId).map((e) => [e.eventType, e.actorType])).toEqual([
        ['catalog.promotion.started', 'SYSTEM'], ['catalog.promotion.ended', 'STAFF']]);
      const [started, ended] = windows(events, running.promotionId);
      expect(new Date(started.occurredAt as string) < new Date(ended.occurredAt as string)).toBe(true);
      // Its window opened ten seconds before it was created: it started when it was created, not before.
      const created = (await gym.call('GET', `/api/v1/promotions/${running.promotionId}`)).body;
      expect(new Date(started.occurredAt as string) > new Date(created.startsAt)).toBe(true);
      expect(windows(events, scheduled.promotionId).map((e) => [e.eventType, e.actorType])).toEqual([['catalog.promotion.ended', 'STAFF']]);
    } finally {
      await service.stop();
    }
  });
});
