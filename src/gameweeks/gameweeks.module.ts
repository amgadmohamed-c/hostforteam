import { Module } from '@nestjs/common';
import { CardsModule } from '../cards/cards.module';
import { LeaguesModule } from '../leagues/leagues.module';
import { GameweeksController } from './gameweeks.controller';
import { GameweeksService } from './gameweeks.service';

@Module({ imports: [LeaguesModule, CardsModule], controllers: [GameweeksController], providers: [GameweeksService] })
export class GameweeksModule {}
