import { Module } from '@nestjs/common';
import { CardsModule } from './cards/cards.module';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { validateEnv } from './config/env';
import { GameweeksModule } from './gameweeks/gameweeks.module';
import { HealthController } from './health/health.controller';
import { LeaderboardModule } from './leaderboard/leaderboard.module';
import { MarketModule } from './market/market.module';
import { MatchesModule } from './matches/matches.module';
import { LeaguesModule } from './leagues/leagues.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PlayersModule } from './players/players.module';
import { PrismaModule } from './prisma/prisma.module';
import { ReservationsModule } from './reservations/reservations.module';
import { RulesModule } from './rules/rules.module';
import { ScoringModule } from './scoring/scoring.module';
import { TeamsModule } from './teams/teams.module';
import { UsersModule } from './users/users.module';
import { RootController } from './root.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // global default; auth endpoints tighten it with @Throttle
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    AuditModule,
    AuthModule,
    UsersModule,
    LeaguesModule,
    PlayersModule,
    GameweeksModule,
    TeamsModule,
    ReservationsModule,
    MatchesModule,
    ScoringModule,
    CardsModule,
    MarketModule,
    LeaderboardModule,
    NotificationsModule,
    RulesModule,
    RootController
  ],
  controllers: [HealthController],
})
export class AppModule {}
