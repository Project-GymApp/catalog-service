import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * `promotion_schedule` (migration 003): each promotion's start and end, read
 * across gyms by the scheduler, so it carries no row-level policy.
 */
@Entity('promotion_schedule')
export class PromotionSchedule {
  @PrimaryColumn('uuid') promotionId!: string;
  @PrimaryColumn('varchar', { length: 5 }) kind!: 'START' | 'END';
  @Column('uuid') tenantId!: string;
  @Column('timestamptz') dueAt!: Date;
  @Column('timestamptz', { nullable: true }) announcedAt!: Date | null;
}
