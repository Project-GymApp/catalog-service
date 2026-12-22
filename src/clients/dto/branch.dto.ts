import { IsString } from 'class-validator';

export class BranchDto {
  @IsString() status!: string;
}
