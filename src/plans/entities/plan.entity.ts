import { Column, Entity, PrimaryColumn } from 'typeorm';
import { numericTransformer } from '../../database/numeric.transformer';

@Entity('plans')
export class Plan {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('varchar', { length: 100 }) name!: string;
  @Column('varchar', { length: 100 }) nameKey!: string;
  @Column('text', { nullable: true }) description!: string | null;
  @Column('int') durationValue!: number;
  @Column('varchar', { length: 5 }) durationUnit!: string;
  @Column('numeric', { precision: 12, scale: 2, transformer: numericTransformer }) basePrice!: number;
  @Column('varchar', { length: 8, default: 'ACTIVE' }) status!: 'ACTIVE' | 'ARCHIVED';
  @Column('boolean', { default: true }) shownOnPage!: boolean;
  @Column('int', { default: 1 }) version!: number;
  @Column('timestamptz', { default: () => 'now()' }) createdAt!: Date;
  @Column('timestamptz', { default: () => 'now()' }) updatedAt!: Date;
}
