import { Module } from '@nestjs/common';
import { LeaguesModule } from '../leagues/leagues.module';
import { MarketController } from './market.controller';
import { MarketService } from './market.service';

@Module({ imports: [LeaguesModule], controllers: [MarketController], providers: [MarketService] })
export class MarketModule {}
