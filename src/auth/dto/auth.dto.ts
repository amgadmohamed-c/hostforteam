import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MaxLength(128) password!: string;
  @IsString() @MinLength(2) @MaxLength(50) displayName!: string;
}
export class LoginDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @IsNotEmpty() @MaxLength(128) password!: string;
}
export class RefreshDto {
  @IsString() @IsNotEmpty() @MaxLength(200) refreshToken!: string;
}
export class LogoutDto {
  @IsOptional() @IsString() @MaxLength(200) refreshToken?: string;
}
export class VerifyEmailDto {
  @IsString() @IsNotEmpty() @MaxLength(200) token!: string;
}
export class ForgotPasswordDto {
  @IsEmail() @MaxLength(254) email!: string;
}
export class ResetPasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(200) token!: string;
  @IsString() @MaxLength(128) newPassword!: string;
}
export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(128) currentPassword!: string;
  @IsString() @MaxLength(128) newPassword!: string;
}
