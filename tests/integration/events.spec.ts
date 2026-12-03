import { Gym } from '../support/gym';
import { EventListener } from '../support/listener';
import { RunningService } from '../support/service';
import { waitFor } from '../support/wait';

/** User Story 6, FR-018, FR-019, SC-006: one event per change, published, naming the staff member. */
describe('events (US6)', () => {
  let service: RunningService;
  let gym: Gym;
  let listener: EventListener;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
    listener = await EventListener.open();
  });

  afterAll(async () => {
    await listener.close();
    await service.stop();
  });

  it('publishes one event per plan change, with 001 envelope, staff actor and payloads per the contract', async () => {
    const plan = await gym.plan({ name: 'Eventos', basePrice: 70000 });
    await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { name: 'Eventos 2' }, { 'If-Match': '"1"' });
    await gym.call('POST', `/api/v1/plans/${plan.planId}/archive`, undefined, { 'If-Match': '"2"' });
    await gym.call('POST', `/api/v1/plans/${plan.planId}/reactivate`, undefined, { 'If-Match': '"3"' });
    // Refused changes publish nothing.
    await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { name: 'x' }, { 'If-Match': '"1"' });

    // Each drain takes only what arrived since the last: keep them all.
    const got: Awaited<ReturnType<EventListener['drain']>> = [];
    const mine = await waitFor(async () => {
      got.push(...(await listener.drain()).filter((e) => e.body.tenantId === gym.tenantId));
      return got.length >= 4 ? got : undefined;
    });
    expect(mine!.map((e) => e.routingKey)).toEqual(['catalog.plan.created', 'catalog.plan.updated', 'catalog.plan.archived', 'catalog.plan.reactivated']);
    expect(mine![0].body).toEqual(expect.objectContaining({
      eventType: 'catalog.plan.created', eventVersion: 1, tenantId: gym.tenantId, actorType: 'STAFF', actorStaffId: gym.staffId,
      payload: { planId: plan.planId, name: 'Eventos', basePrice: 70000 },
    }));
    expect(mine![1].body.payload).toEqual({ planId: plan.planId, changedFields: ['name'] });
    expect(mine!.every((e) => typeof e.body.eventId === 'string' && typeof e.body.occurredAt === 'string')).toBe(true);
  });

  it('ending a promotion early publishes its end at once, by the staff member', async () => {
    const plan = await gym.plan();
    const promo = await gym.promotion([plan.planId]);
    await gym.call('POST', `/api/v1/promotions/${promo.promotionId}/end`, undefined, { 'If-Match': '"1"' });
    const ended = await waitFor(async () =>
      (await listener.drain()).find((e) => e.routingKey === 'catalog.promotion.ended' && e.body.payload.promotionId === promo.promotionId));
    expect(ended!.body).toEqual(expect.objectContaining({ actorType: 'STAFF', actorStaffId: gym.staffId }));
  });
});
