import type { PromotionState } from './promotion-state.interface';

export interface PromotionView {
  promotionId: string;
  name: string;
  code: string;
  requirement: string | null;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  startsAt: string;
  endsAt: string;
  endedAt: string | null;
  state: PromotionState;
  planIds: string[];
  version: number;
}
