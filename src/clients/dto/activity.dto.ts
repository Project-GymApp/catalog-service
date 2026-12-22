import { IsIn, IsUUID } from 'class-validator';

export class ActivityDto {
  @IsUUID() activityId!: string;
  @IsIn(['FREE', 'INCLUDED']) kind!: 'FREE' | 'INCLUDED';
  @IsIn(['ACTIVE', 'ARCHIVED']) status!: 'ACTIVE' | 'ARCHIVED';
}
