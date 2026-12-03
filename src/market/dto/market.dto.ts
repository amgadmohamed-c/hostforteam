import { Type } from 'class-transformer';
import { IsDate, IsOptional } from 'class-validator';

export class PreviewMarketDto {
  /** defaults: end = now, start = end of the last published update (or now minus updateIntervalDays) */
  @IsOptional() @Type(() => Date) @IsDate() periodStart?: Date;
  @IsOptional() @Type(() => Date) @IsDate() periodEnd?: Date;
}
