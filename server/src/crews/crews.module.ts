import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MemberAuthGuard } from '../auth/member-auth.guard';
import { OwnerAuthGuard } from '../auth/owner-auth.guard';
import { CrewEvents } from './crew-events';
import { Crew } from './crew.entity';
import { CrewsController } from './crews.controller';
import { CrewsService } from './crews.service';
import { Member } from './member.entity';
import { MembersController } from './members.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Crew, Member])],
  controllers: [CrewsController, MembersController],
  providers: [CrewsService, CrewEvents, MemberAuthGuard, OwnerAuthGuard],
  exports: [CrewsService, CrewEvents],
})
export class CrewsModule {}
