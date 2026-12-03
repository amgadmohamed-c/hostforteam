import { ApiProperty } from '@nestjs/swagger';

/** GET /health — process liveness. */
export class LiveResponseDto {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

/** GET /health/ready — database reachability; 503 when the DB is down. */
export class ReadyResponseDto {
  @ApiProperty({ enum: ['ready'] })
  status!: 'ready';
}
