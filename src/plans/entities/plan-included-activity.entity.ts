import { Column, Entity, PrimaryColumn } from 'typeorm';

/** `plan_included_activities` (migration 005): an activity a plan includes; switched off, never deleted. */
@Entity('plan_included_activities')
export class PlanIncludedActivity {
  @PrimaryColumn('uuid') planId!: string;
  @PrimaryColumn('uuid') activityId!: string;
  @Column('uuid') tenantId!: string;
  @Column('boolean', { default: true }) active!: boolean;
  @Column('timestamptz', { default: () => 'now()' }) updatedAt!: Date;
}
