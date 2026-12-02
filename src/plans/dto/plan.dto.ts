import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const DURATION_UNITS = ['DAY', 'WEEK', 'MONTH', 'YEAR'] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];

const Trim = () => Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
/** Exact to the cent, non-negative, within numeric(12,2). */
const Money = () => [Type(() => Number), IsNumber({ maxDecimalPlaces: 2 }), Min(0), Max(9_999_999_999.99)];
const apply = (decorators: PropertyDecorator[]): PropertyDecorator => (target, key) => decorators.forEach((d) => d(target, key));

export class CreatePlanDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) durationValue!: number;
  @IsIn(DURATION_UNITS) durationUnit!: DurationUnit;
  @apply(Money()) basePrice!: number;
  @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) branchIds!: string[];
}

export class UpdatePlanDto {
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) durationValue?: number;
  @IsOptional() @IsIn(DURATION_UNITS) durationUnit?: DurationUnit;
  @IsOptional() @apply(Money()) basePrice?: number;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) branchIds?: string[];
}

export class ListPlansDto {
  @IsOptional() @IsIn(['ACTIVE', 'ARCHIVED']) status?: 'ACTIVE' | 'ARCHIVED';
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,300}$/) cursor?: string;
}
