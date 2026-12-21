export interface PlanView {
  planId: string;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: string;
  basePrice: number;
  status: 'ACTIVE' | 'ARCHIVED';
  branchIds: string[];
  /** Activities of Scheduling this plan includes (014 FR-031). */
  includedActivityIds: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
}
