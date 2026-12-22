import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('promotion_schedule')
export class PromotionSchedule {
  @PrimaryColumn('uuid') promotionId!: string;
  @PrimaryColumn('varchar', { length: 5 }) kind!: 'START' | 'END';
  @Column('uuid') tenantId!: string;
  @Column('timestamptz') dueAt!: Date;
  @Column('timestamptz', { nullable: true }) announcedAt!: Date | null;
}
