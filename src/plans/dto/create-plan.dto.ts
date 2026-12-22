import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsBoolean, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Money } from '../../common/validators/money';
import { Trim } from '../../common/validators/trim';
import { DURATION_UNITS, type DurationUnit } from '../interfaces/duration-unit.interface';

export class CreatePlanDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) durationValue!: number;
  @IsIn(DURATION_UNITS) durationUnit!: DurationUnit;
  @Money() basePrice!: number;
  @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) branchIds!: string[];
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', { each: true }) includedActivityIds?: string[];
  @IsOptional() @IsBoolean() shownOnPage?: boolean;
}
