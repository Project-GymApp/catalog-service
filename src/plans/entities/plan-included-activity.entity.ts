import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('plan_included_activities')
export class PlanIncludedActivity {
  @PrimaryColumn('uuid') planId!: string;
  @PrimaryColumn('uuid') activityId!: string;
  @Column('uuid') tenantId!: string;
  @Column('boolean', { default: true }) active!: boolean;
  @Column('timestamptz', { default: () => 'now()' }) updatedAt!: Date;
}
