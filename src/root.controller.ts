import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from './auth/public.decorator';

@Public()
@SkipThrottle()
@Controller()
export class RootController {
  @Get()
  root() {
    return { status: 'ok' };
  }
}