export interface PlanView {
  planId: string;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: string;
  basePrice: number;
  status: 'ACTIVE' | 'ARCHIVED';
  branchIds: string[];
  includedActivityIds: string[];
  shownOnPage: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}
