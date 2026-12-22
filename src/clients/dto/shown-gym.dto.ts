import { IsArray, IsUUID } from 'class-validator';

export class ShownGymDto {
  @IsUUID('loose') tenantId!: string;
  @IsArray() @IsUUID('loose', { each: true }) activeBranchIds!: string[];
}
