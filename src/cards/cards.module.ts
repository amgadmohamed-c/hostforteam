import { Module } from '@nestjs/common';
import { LeaguesModule } from '../leagues/leagues.module';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({ imports: [LeaguesModule], controllers: [CardsController], providers: [CardsService], exports: [CardsService] })
export class CardsModule {}
