import { Column, Entity, PrimaryColumn } from 'typeorm';

/** `plan_branches` (migration 002): where a plan is offered; switched off, never deleted. */
@Entity('plan_branches')
export class PlanBranch {
  @PrimaryColumn('uuid') planId!: string;
  @PrimaryColumn('uuid') branchId!: string;
  @Column('uuid') tenantId!: string;
  @Column('boolean', { default: true }) active!: boolean;
  @Column('timestamptz', { default: () => 'now()' }) updatedAt!: Date;
}
