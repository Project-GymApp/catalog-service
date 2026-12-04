import { Column, Entity, PrimaryColumn } from 'typeorm';
import { numericTransformer } from '../../database/numeric.transformer';

/**
 * `promotions` (migration 003). `codeKey` is `upper(btrim(code))`; the table
 * refuses two overlapping windows with one code (exclusion constraint
 * promotions_code_window, research R-304).
 */
@Entity('promotions')
export class Promotion {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('varchar', { length: 100 }) name!: string;
  @Column('varchar', { length: 30 }) code!: string;
  @Column('varchar', { length: 30 }) codeKey!: string;
  @Column('text', { nullable: true }) requirement!: string | null;
  @Column('varchar', { length: 10 }) discountType!: 'PERCENTAGE' | 'FIXED';
  @Column('numeric', { precision: 12, scale: 2, transformer: numericTransformer }) discountValue!: number;
  @Column('timestamptz') startsAt!: Date;
  @Column('timestamptz') endsAt!: Date;
  @Column('timestamptz', { nullable: true }) endedAt!: Date | null;
  @Column('int', { default: 1 }) version!: number;
  @Column('timestamptz', { default: () => 'now()' }) createdAt!: Date;
  @Column('timestamptz', { default: () => 'now()' }) updatedAt!: Date;
}
