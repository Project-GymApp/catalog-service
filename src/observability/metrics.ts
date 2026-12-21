import { Injectable } from '@nestjs/common';
import { Counter, Registry } from 'prom-client';

/**
 * No tenant label: tenant identity is in logs, without a series
 * per gym. Labels are closed sets: event types and outcome codes.
 */
@Injectable()
export class Metrics {
  readonly registry = new Registry();

  private readonly published = new Counter({
    name: 'catalog_events_published_total',
    help: 'Events published from the outbox',
    labelNames: ['type'] as const,
    registers: [this.registry],
  });

  private readonly terms = new Counter({
    name: 'catalog_purchasable_terms_total',
    help: 'C8 answers by outcome',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });

  private readonly announced = new Counter({
    name: 'catalog_promotion_windows_announced_total',
    help: 'Promotion starts and ends announced by the scheduler',
    labelNames: ['kind'] as const,
    registers: [this.registry],
  });

  private readonly calls = new Counter({
    name: 'catalog_dependency_calls_total',
    help: 'Outbound calls by dependency and outcome',
    labelNames: ['dependency', 'outcome'] as const,
    registers: [this.registry],
  });

  call(dependency: 'scheduling' | 'auth', outcome: 'ok' | 'refused' | 'unavailable'): void {
    this.calls.inc({ dependency, outcome });
  }

  event(type: string): void {
    this.published.inc({ type });
  }

  purchasableTerms(outcome: 'ok' | 'not-found' | 'plan-archived' | 'not-offered-here' | 'invalid-code'): void {
    this.terms.inc({ outcome });
  }

  windowAnnounced(kind: 'START' | 'END'): void {
    this.announced.inc({ kind });
  }

  scrape(): Promise<string> {
    return this.registry.metrics();
  }
}
