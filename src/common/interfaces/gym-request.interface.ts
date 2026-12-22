import type { Request } from 'express';

export interface GymRequest extends Request {
  gym?: { tenantId: string; token: string };
}
