import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { CURSOR } from '../../common/validators/patterns';
import type { PromotionState } from '../interfaces/promotion-state.interface';

export class ListPromotionsDto {
  @IsOptional() @IsIn(['scheduled', 'running', 'finished']) state?: PromotionState;
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @Matches(CURSOR) cursor?: string;
}
