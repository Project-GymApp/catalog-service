import type { Request } from 'express';

/** A request carrying a verified C21 service token; the gym is its header. */
export interface ServiceRequest extends Request {
  tenantId?: string;
}
