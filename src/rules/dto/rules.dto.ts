import { IsObject } from 'class-validator';

/** Partial rule config. Shape is validated by the strict zod override schema in the domain layer. */
export class RuleOverridesDto {
  @IsObject() overrides!: Record<string, unknown>;
}
