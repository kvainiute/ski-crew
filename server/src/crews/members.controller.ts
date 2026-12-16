import { Body, Controller, Delete, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentMember } from '../auth/current.decorators';
import { MemberAuthGuard } from '../auth/member-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { type UpdateMemberInput, UpdateMemberSchema } from './crews.schemas';
import { CrewsService } from './crews.service';
import type { Member } from './member.entity';

interface MemberView {
  memberId: string;
  crewId: string;
  name: string;
  colour: string;
}

function toView(member: Member): MemberView {
  return { memberId: member.id, crewId: member.crewId, name: member.name, colour: member.colour };
}

@Controller('members/me')
@UseGuards(MemberAuthGuard)
export class MembersController {
  constructor(private readonly crews: CrewsService) {}

  @Get()
  get(@CurrentMember() member: Member): MemberView {
    return toView(member);
  }

  @Patch()
  async rename(
    @CurrentMember() member: Member,
    @Body(new ZodValidationPipe(UpdateMemberSchema)) body: UpdateMemberInput,
  ): Promise<MemberView> {
    return toView(await this.crews.renameMember(member, body.name));
  }

  @Post('token')
  @HttpCode(200)
  async rotateToken(@CurrentMember() member: Member): Promise<{ token: string }> {
    return { token: await this.crews.rotateMemberToken(member) };
  }

  @Delete()
  @HttpCode(204)
  leave(@CurrentMember() member: Member): Promise<void> {
    return this.crews.leave(member);
  }
}
