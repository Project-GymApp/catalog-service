import { Gym } from '../support/gym';
import { EventListener } from '../support/listener';
import { Proxy } from '../support/proxy';
import { RunningService } from '../support/service';
import { waitFor } from '../support/wait';

/** User Story 6, FR-019: changes never wait for the broker; their events follow it back, in order, once. */
describe('broker outage (US6)', () => {
  it('accepts changes with the broker down and publishes them when it returns', async () => {
    const mq = Proxy.for(process.env.TEST_AMQP_URL!);
    await mq.up();
    const url = new URL(process.env.TEST_AMQP_URL!);
    url.hostname = '127.0.0.1';
    url.port = String(mq.port);
    const service = await RunningService.start({ BROKER_URL: url.toString() });
    const listener = await EventListener.open();
    try {
      await mq.down();
      const gym = await Gym.open(service);
      const plan = await gym.plan();
      expect((await gym.call('PATCH', `/api/v1/plans/${plan.planId}`, { description: 'durante la caída' }, { 'If-Match': '"1"' })).status).toBe(200);

      await mq.up();
      // Each drain takes only what arrived since the last: keep them all.
      const got: Awaited<ReturnType<EventListener['drain']>> = [];
      const mine = await waitFor(async () => {
        got.push(...(await listener.drain()).filter((e) => e.body.tenantId === gym.tenantId));
        return got.length >= 2 ? got : undefined;
      }, 30_000, 500);
      expect(mine!.map((e) => e.routingKey)).toEqual(['catalog.plan.created', 'catalog.plan.updated']);
    } finally {
      await listener.close();
      await service.stop();
      await mq.down();
    }
  });
});
