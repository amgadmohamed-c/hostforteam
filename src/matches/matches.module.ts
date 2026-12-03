import { Module } from '@nestjs/common';
import { LeaguesModule } from '../leagues/leagues.module';
import { ScoringModule } from '../scoring/scoring.module';
import { MatchesController } from './matches.controller';
import { MatchesService } from './matches.service';
import { StatsService } from './stats.service';

@Module({ imports: [LeaguesModule, ScoringModule], controllers: [MatchesController], providers: [MatchesService, StatsService] })
export class MatchesModule {}
