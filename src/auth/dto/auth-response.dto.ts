import { ApiProperty } from '@nestjs/swagger';

/** Shape returned by AuthService.issueSession / toPair. */
export class TokenPairResponseDto {
  @ApiProperty({ description: 'JWT access token (HS256), must be sent as Bearer token' })
  accessToken!: string;

  @ApiProperty({ example: 3600, description: 'Lifetime of accessToken in seconds' })
  accessTokenExpiresIn!: number;

  @ApiProperty({ description: 'Opaque refresh token; rotate it via POST /auth/refresh' })
  refreshToken!: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Absolute expiry of refreshToken' })
  refreshTokenExpiresAt!: Date;
}

export class AuthUserResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'player@example.com' })
  email!: string;

  @ApiProperty({ description: 'True once the email verification link has been used' })
  emailVerified!: boolean;
}

/** POST /auth/register and POST /auth/login return the user plus a fresh token pair. */
export class AuthSessionResponseDto extends TokenPairResponseDto {
  @ApiProperty({ type: () => AuthUserResponseDto })
  user!: AuthUserResponseDto;
}
