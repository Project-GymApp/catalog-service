import type { INestApplication } from '@nestjs/common';

/** The two listeners over one core (research R-201). */
export interface Listeners {
  readonly application: INestApplication;
  readonly management: INestApplication;
}
