import { Module } from '@nestjs/common';
import { LeagueAccessGuard } from './league-access.guard';
import { RulesModule } from '../rules/rules.module';
import { LeagueRulesController } from './league-rules.controller';
import { LeaguesController } from './leagues.controller';
import { LeaguesService } from './leagues.service';

@Module({
  imports: [RulesModule],
  controllers: [LeaguesController, LeagueRulesController],
  providers: [LeaguesService, LeagueAccessGuard],
  exports: [LeagueAccessGuard],
})
export class LeaguesModule {}
