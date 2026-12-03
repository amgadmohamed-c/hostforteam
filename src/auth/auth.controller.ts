import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { AuthService, ClientInfo } from './auth.service';
import { AuthUser, CurrentUser } from './auth-user';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  LogoutDto,
  RefreshDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';
import { AuthSessionResponseDto, TokenPairResponseDto } from './dto/auth-response.dto';
import { Public } from './public.decorator';

const client = (req: Request): ClientInfo => ({ userAgent: req.headers['user-agent'], ip: req.ip });
const STRICT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @Throttle(STRICT) @Post('register')
  @ApiOperation({ summary: 'Create an account and start a session' })
  @ApiCreatedResponse({ type: AuthSessionResponseDto, description: 'Account created; a verification email is sent' })
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.auth.register(dto, client(req));
  }

  @Public() @Throttle(STRICT) @HttpCode(200) @Post('login')
  @ApiOkResponse({ type: AuthSessionResponseDto, description: 'Session started' })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto, client(req));
  }

  @Public() @Throttle({ default: { limit: 20, ttl: 60_000 } }) @HttpCode(200) @Post('refresh')
  @ApiOperation({ summary: 'Rotate the refresh token. Reusing an old one revokes the whole session chain.' })
  @ApiOkResponse({ type: TokenPairResponseDto, description: 'New token pair; the old refresh token is invalidated' })
  refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    return this.auth.refresh(dto.refreshToken, client(req));
  }

  @ApiBearerAuth() @HttpCode(204) @Post('logout')
  @ApiNoContentResponse({ description: 'Session chain revoked' })
  async logout(@CurrentUser() u: AuthUser, @Body() dto: LogoutDto): Promise<void> {
    await this.auth.logout(u.id, u.familyId, dto.refreshToken);
  }

  @ApiBearerAuth() @HttpCode(204) @Post('logout-all')
  @ApiNoContentResponse({ description: 'Every session of the user revoked' })
  async logoutAll(@CurrentUser() u: AuthUser): Promise<void> {
    await this.auth.logoutAll(u.id);
  }

  @Public() @Throttle(STRICT) @HttpCode(204) @Post('verify-email')
  @ApiNoContentResponse({ description: 'Email verified' })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    await this.auth.verifyEmail(dto.token);
  }

  @ApiBearerAuth() @Throttle(STRICT) @HttpCode(204) @Post('resend-verification')
  @ApiNoContentResponse({ description: 'A new verification email has been queued (no-op if already verified)' })
  async resend(@CurrentUser() u: AuthUser): Promise<void> {
    await this.auth.resendVerification(u.id);
  }

  @Public() @Throttle(STRICT) @HttpCode(204) @Post('forgot-password')
  @ApiOperation({ summary: 'Always 204, whether or not the email exists' })
  @ApiNoContentResponse({ description: 'Always 204, whether or not the email exists' })
  async forgot(@Body() dto: ForgotPasswordDto): Promise<void> {
    await this.auth.forgotPassword(dto.email);
  }

  @Public() @Throttle(STRICT) @HttpCode(204) @Post('reset-password')
  @ApiNoContentResponse({ description: 'Password changed; all existing sessions revoked' })
  async reset(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.auth.resetPassword(dto.token, dto.newPassword);
  }

  @ApiBearerAuth() @Throttle(STRICT) @HttpCode(204) @Post('change-password')
  @ApiNoContentResponse({ description: 'Password changed; every other device signed out' })
  async change(@CurrentUser() u: AuthUser, @Body() dto: ChangePasswordDto): Promise<void> {
    await this.auth.changePassword(u.id, u.familyId, dto.currentPassword, dto.newPassword);
  }
}
