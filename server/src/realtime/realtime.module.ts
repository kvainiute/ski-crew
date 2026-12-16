import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CrewsModule } from '../crews/crews.module';
import { Member } from '../crews/member.entity';
import { PointsModule } from '../points/points.module';
import { RealtimeGateway } from './realtime.gateway';

@Module({
  imports: [TypeOrmModule.forFeature([Member]), CrewsModule, PointsModule],
  providers: [RealtimeGateway],
})
export class RealtimeModule {}
