import { Module } from '@nestjs/common';
import { LeaguesModule } from '../leagues/leagues.module';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({ imports: [LeaguesModule], controllers: [ReservationsController], providers: [ReservationsService] })
export class ReservationsModule {}
