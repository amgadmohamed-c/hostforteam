import { Module } from '@nestjs/common';
import { CardsModule } from '../cards/cards.module';
import { LeaguesModule } from '../leagues/leagues.module';
import { CaptainService } from './captain.service';
import { TeamsController } from './teams.controller';
import { TeamsService } from './teams.service';
import { TransfersService } from './transfers.service';

@Module({ imports: [LeaguesModule, CardsModule], controllers: [TeamsController], providers: [TeamsService, TransfersService, CaptainService] })
export class TeamsModule {}
