import { Module } from '@nestjs/common';
import { LeaguesModule } from '../leagues/leagues.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';

@Module({ imports: [LeaguesModule, NotificationsModule], controllers: [LeaderboardController], providers: [LeaderboardService] })
export class LeaderboardModule {}
