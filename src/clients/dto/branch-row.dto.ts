import { IsString, IsUUID } from 'class-validator';

export class BranchRowDto {
  @IsUUID('loose') branchId!: string;
  @IsString() status!: string;
}
