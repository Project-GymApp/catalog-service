import { IsString } from 'class-validator';

/** The part of Organization's C5 branch answer this service reads. Any status but ACTIVE means not open. */
export class BranchDto {
  @IsString() status!: string;
}
