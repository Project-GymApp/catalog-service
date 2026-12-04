import { Column, Entity, PrimaryColumn } from 'typeorm';

/** `promotion_plans` (migration 003): the plans a promotion covers; switched off, never deleted. */
@Entity('promotion_plans')
export class PromotionPlan {
  @PrimaryColumn('uuid') promotionId!: string;
  @PrimaryColumn('uuid') planId!: string;
  @Column('uuid') tenantId!: string;
  @Column('boolean', { default: true }) active!: boolean;
}
