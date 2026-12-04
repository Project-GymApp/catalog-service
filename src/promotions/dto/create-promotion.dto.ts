import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { INSTANT } from '../../common/validators/patterns';
import { Trim } from '../../common/validators/trim';
import { PROMOTION_CODE } from './promotion-code';

export class CreatePromotionDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @Trim() @Matches(PROMOTION_CODE) code!: string;
  @IsOptional() @IsString() @MaxLength(500) requirement?: string;
  @IsIn(['PERCENTAGE', 'FIXED']) discountType!: 'PERCENTAGE' | 'FIXED';
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9_999_999_999.99) discountValue!: number;
  @IsISO8601({ strict: true }) @Matches(INSTANT) startsAt!: string;
  @IsISO8601({ strict: true }) @Matches(INSTANT) endsAt!: string;
  @IsArray() @ArrayMinSize(1) @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) planIds!: string[];
}
