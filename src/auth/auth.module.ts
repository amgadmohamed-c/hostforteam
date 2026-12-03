import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { MailPort, MailService } from './mail.port';
import { VerifiedEmailGuard } from './verified-email.guard';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: MailPort, useClass: MailService },
    // order matters: throttle first (also protects unauthenticated routes), then authenticate
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // no-op unless a route carries @RequireVerifiedEmail()
    { provide: APP_GUARD, useClass: VerifiedEmailGuard },
  ],
  exports: [JwtModule],
})
export class AuthModule {}
