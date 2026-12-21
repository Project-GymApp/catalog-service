import { IsIn, IsUUID } from 'class-validator';

/** Scheduling's C34 answer; only what a plan needs is read. */
export class ActivityDto {
  @IsUUID() activityId!: string;
  @IsIn(['FREE', 'INCLUDED']) kind!: 'FREE' | 'INCLUDED';
  @IsIn(['ACTIVE', 'ARCHIVED']) status!: 'ACTIVE' | 'ARCHIVED';
}
