import { IsISO8601, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import { INSTANT } from '../../common/validators/patterns';

export class TermsQueryDto {
  @IsUUID() branchId!: string;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(INSTANT) at?: string;
  @IsOptional() @IsString() @Matches(/^\s*[A-Za-z0-9-]{1,40}\s*$/) code?: string;
}
