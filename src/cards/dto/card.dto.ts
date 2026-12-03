import { CardType } from '@prisma/client';
import { IsEnum, IsString, Length } from 'class-validator';

export class ActivateCardDto {
  @IsEnum(CardType) type!: CardType;
  /** client-generated; retrying with the same key never consumes a second card */
  @IsString() @Length(8, 100) idempotencyKey!: string;
}
export class GrantCardDto {
  @IsEnum(CardType) type!: CardType;
}
