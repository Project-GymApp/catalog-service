import { Column, Entity, PrimaryColumn } from 'typeorm';

/** `outbox` (migration 004): one row per event, written with the change it announces (research R-307). */
@Entity('outbox')
export class Outbox {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid', { nullable: true }) tenantId!: string | null;
  @Column('varchar', { length: 100 }) eventType!: string;
  @Column('jsonb') payload!: Record<string, unknown>;
  @Column('timestamptz') occurredAt!: Date;
  @Column('timestamptz', { nullable: true }) publishedAt!: Date | null;
  @Column('int', { default: 0 }) attempts!: number;
}
