export interface PagePlan {
  planId: string;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: string;
  basePrice: number;
  branchIds: string[];
}
