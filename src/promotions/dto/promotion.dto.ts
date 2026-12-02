import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsISO8601,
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

const Trim = () => Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
/** 3-30 letters, digits or hyphens, any case (FR-009). */
const CODE = /^[A-Za-z0-9-]{3,30}$/;
/** An instant with an explicit offset: never a bare date (research R-305). */
const INSTANT = /(Z|[+-]\d{2}:\d{2})$/;

export class CreatePromotionDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @Trim() @Matches(CODE) code!: string;
  @IsOptional() @IsString() @MaxLength(500) requirement?: string;
  @IsIn(['PERCENTAGE', 'FIXED']) discountType!: 'PERCENTAGE' | 'FIXED';
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9_999_999_999.99) discountValue!: number;
  @IsISO8601({ strict: true }) @Matches(INSTANT) startsAt!: string;
  @IsISO8601({ strict: true }) @Matches(INSTANT) endsAt!: string;
  @IsArray() @ArrayMinSize(1) @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) planIds!: string[];
}

export class UpdatePromotionDto {
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @Trim() @Matches(CODE) code?: string;
  @IsOptional() @IsString() @MaxLength(500) requirement?: string;
  @IsOptional() @IsIn(['PERCENTAGE', 'FIXED']) discountType?: 'PERCENTAGE' | 'FIXED';
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9_999_999_999.99) discountValue?: number;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(INSTANT) startsAt?: string;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(INSTANT) endsAt?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) planIds?: string[];
}

export class ListPromotionsDto {
  @IsOptional() @IsIn(['scheduled', 'running', 'finished']) state?: 'scheduled' | 'running' | 'finished';
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,300}$/) cursor?: string;
}
