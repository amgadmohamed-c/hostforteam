import { Module } from '@nestjs/common';
import { LeaguesModule } from '../leagues/leagues.module';
import { ApplicationsService } from './applications.service';
import { PlayersController } from './players.controller';
import { PlayersService } from './players.service';

@Module({
  imports: [LeaguesModule],
  controllers: [PlayersController],
  providers: [PlayersService, ApplicationsService],
})
export class PlayersModule {}
