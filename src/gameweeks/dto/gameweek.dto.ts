import { Type } from 'class-transformer';
import { IsDate } from 'class-validator';

export class CreateGameweekDto {
  /** ISO-8601 instants (UTC or with offset) */
  @Type(() => Date) @IsDate() startsAt!: Date;
  @Type(() => Date) @IsDate() endsAt!: Date;
  /** after this instant no transfers are accepted */
  @Type(() => Date) @IsDate() transferDeadline!: Date;
}
