import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UserProfileResponseDto {
  @ApiProperty({ minLength: 2, maxLength: 50 })
  displayName!: string;

  @ApiPropertyOptional({ nullable: true, description: 'Unique handle; null until the user claims one' })
  username!: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 300 })
  bio!: string | null;
}

/** GET /users/me */
export class MeResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'player@example.com' })
  email!: string;

  @ApiProperty({ description: 'True once the email verification link has been used' })
  emailVerified!: boolean;

  @ApiPropertyOptional({ type: () => UserProfileResponseDto, nullable: true, description: 'Profile block; null if the profile row is missing' })
  profile!: UserProfileResponseDto | null;
}
