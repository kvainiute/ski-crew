import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { OwnedCrew } from '../auth/current.decorators';
import { OwnerAuthGuard } from '../auth/owner-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { Crew } from './crew.entity';
import {
  type CreateCrewInput,
  CreateCrewSchema,
  type JoinCrewInput,
  JoinCrewSchema,
  type UpdateCrewInput,
  UpdateCrewSchema,
} from './crews.schemas';
import { type CreatedCrew, CrewsService, type JoinedCrew } from './crews.service';

@Controller('crews')
export class CrewsController {
  constructor(private readonly crews: CrewsService) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  create(@Body(new ZodValidationPipe(CreateCrewSchema)) body: CreateCrewInput): Promise<CreatedCrew> {
    return this.crews.create(body);
  }

  @Post('join')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  join(@Body(new ZodValidationPipe(JoinCrewSchema)) body: JoinCrewInput): Promise<JoinedCrew> {
    return this.crews.join(body);
  }

  @Patch(':crewId')
  @UseGuards(OwnerAuthGuard)
  async update(
    @OwnedCrew() crew: Crew,
    @Body(new ZodValidationPipe(UpdateCrewSchema)) body: UpdateCrewInput,
  ): Promise<{ crewId: string; name: string; locked: boolean }> {
    const updated = await this.crews.setLocked(crew, body.locked);
    return { crewId: updated.id, name: updated.name, locked: updated.locked };
  }

  @Post(':crewId/join-code')
  @HttpCode(200)
  @UseGuards(OwnerAuthGuard)
  async rotateJoinCode(@OwnedCrew() crew: Crew): Promise<{ joinCode: string }> {
    return { joinCode: await this.crews.rotateJoinCode(crew) };
  }

  @Get(':crewId/members')
  @UseGuards(OwnerAuthGuard)
  async listMembers(@OwnedCrew() crew: Crew): Promise<{
    members: { memberId: string; name: string; colour: string; createdAt: Date }[];
  }> {
    const members = await this.crews.listMembers(crew.id);
    return {
      members: members.map((m) => ({ memberId: m.id, name: m.name, colour: m.colour, createdAt: m.createdAt })),
    };
  }

  @Delete(':crewId/members/:memberId')
  @HttpCode(204)
  @UseGuards(OwnerAuthGuard)
  removeMember(
    @OwnedCrew() crew: Crew,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ): Promise<void> {
    return this.crews.removeMember(crew.id, memberId);
  }
}
