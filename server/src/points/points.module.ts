import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Member } from '../crews/member.entity';
import { Point } from './point.entity';
import { PointsService } from './points.service';

@Module({
  imports: [TypeOrmModule.forFeature([Point, Member])],
  providers: [PointsService],
  exports: [PointsService],
})
export class PointsModule {}
