import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { INSTANT } from '../../common/validators/patterns';
import { Trim } from '../../common/validators/trim';
import { PROMOTION_CODE } from './promotion-code';

export class UpdatePromotionDto {
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @Trim() @Matches(PROMOTION_CODE) code?: string;
  @IsOptional() @IsString() @MaxLength(500) requirement?: string;
  @IsOptional() @IsIn(['PERCENTAGE', 'FIXED']) discountType?: 'PERCENTAGE' | 'FIXED';
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9_999_999_999.99) discountValue?: number;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(INSTANT) startsAt?: string;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(INSTANT) endsAt?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) planIds?: string[];
}
