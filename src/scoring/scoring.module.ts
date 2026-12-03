import { Module } from '@nestjs/common';
import { LeaguesModule } from '../leagues/leagues.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ScoringController } from './scoring.controller';
import { ScoringService } from './scoring.service';

@Module({ imports: [LeaguesModule, NotificationsModule], controllers: [ScoringController], providers: [ScoringService], exports: [ScoringService] })
export class ScoringModule {}
