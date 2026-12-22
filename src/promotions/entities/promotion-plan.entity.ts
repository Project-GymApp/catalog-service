import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('promotion_plans')
export class PromotionPlan {
  @PrimaryColumn('uuid') promotionId!: string;
  @PrimaryColumn('uuid') planId!: string;
  @Column('uuid') tenantId!: string;
  @Column('boolean', { default: true }) active!: boolean;
}
