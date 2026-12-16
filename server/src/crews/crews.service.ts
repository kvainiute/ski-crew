import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { isUniqueViolation } from '../common/postgres-errors';
import { generateJoinCode, generateToken, hashToken, normaliseJoinCode } from '../common/tokens';
import { pickColour } from './colours';
import { CrewEvents } from './crew-events';
import { Crew } from './crew.entity';
import type { CreateCrewInput, JoinCrewInput } from './crews.schemas';
import { Member } from './member.entity';

const JOIN_CODE_ATTEMPTS = 5;

export interface CreatedCrew {
  crewId: string;
  joinCode: string;
  ownerToken: string;
}

export interface JoinedCrew {
  memberId: string;
  crewId: string;
  token: string;
  colour: string;
}

@Injectable()
export class CrewsService {
  private readonly logger = new Logger(CrewsService.name);

  constructor(
    @InjectRepository(Crew) private readonly crews: Repository<Crew>,
    @InjectRepository(Member) private readonly members: Repository<Member>,
    private readonly events: CrewEvents,
  ) {}

  async create(input: CreateCrewInput): Promise<CreatedCrew> {
    const ownerToken = generateToken();
    const crew = await this.withFreshJoinCode((joinCode) =>
      this.crews.save(
        this.crews.create({ name: input.name, joinCode, ownerTokenHash: hashToken(ownerToken) }),
      ),
    );
    this.logger.log({ crewId: crew.id }, 'crew created');
    return { crewId: crew.id, joinCode: crew.joinCode, ownerToken };
  }

  async join(input: JoinCrewInput): Promise<JoinedCrew> {
    const crew = await this.crews.findOneBy({ joinCode: normaliseJoinCode(input.joinCode) });
    if (!crew) {
      throw new NotFoundException('unknown join code');
    }
    if (crew.locked) {
      throw new ForbiddenException('crew_locked');
    }

    const taken = await this.members.find({ select: { colour: true }, where: { crewId: crew.id } });
    const token = generateToken();
    let member: Member;
    try {
      member = await this.members.save(
        this.members.create({
          crewId: crew.id,
          name: input.name,
          deviceId: input.deviceId,
          colour: pickColour(taken.map((m) => m.colour)),
          tokenHash: hashToken(token),
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error, 'member_crew_device_uq')) {
        throw new ConflictException('device already joined this crew');
      }
      throw error;
    }

    this.logger.log({ crewId: crew.id, memberId: member.id }, 'member joined');
    this.events.emit('memberJoined', {
      crewId: crew.id,
      memberId: member.id,
      name: member.name,
      colour: member.colour,
    });
    return { memberId: member.id, crewId: crew.id, token, colour: member.colour };
  }

  async setLocked(crew: Crew, locked: boolean): Promise<Crew> {
    crew.locked = locked;
    await this.crews.update({ id: crew.id }, { locked });
    this.logger.log({ crewId: crew.id, locked }, 'crew lock changed');
    return crew;
  }

  async rotateJoinCode(crew: Crew): Promise<string> {
    crew.joinCode = await this.withFreshJoinCode(async (joinCode) => {
      await this.crews.update({ id: crew.id }, { joinCode });
      return joinCode;
    });
    this.logger.log({ crewId: crew.id }, 'join code rotated');
    return crew.joinCode;
  }

  listMembers(crewId: string): Promise<Member[]> {
    return this.members.find({ where: { crewId }, order: { createdAt: 'ASC' } });
  }

  async removeMember(crewId: string, memberId: string): Promise<void> {
    const result = await this.members.delete({ id: memberId, crewId });
    if (!result.affected) {
      throw new NotFoundException('unknown member');
    }
    this.logger.log({ crewId, memberId }, 'member removed');
    this.events.emit('memberLeft', { crewId, memberId });
  }

  async renameMember(member: Member, name: string): Promise<Member> {
    member.name = name;
    await this.members.update({ id: member.id }, { name });
    return member;
  }

  async rotateMemberToken(member: Member): Promise<string> {
    const token = generateToken();
    await this.members.update({ id: member.id }, { tokenHash: hashToken(token) });
    this.logger.log({ crewId: member.crewId, memberId: member.id }, 'member token rotated');
    this.events.emit('memberTokenReplaced', { crewId: member.crewId, memberId: member.id });
    return token;
  }

  async leave(member: Member): Promise<void> {
    await this.members.delete({ id: member.id });
    this.logger.log({ crewId: member.crewId, memberId: member.id }, 'member left');
    this.events.emit('memberLeft', { crewId: member.crewId, memberId: member.id });
  }

  private async withFreshJoinCode<T>(write: (joinCode: string) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await write(generateJoinCode());
      } catch (error) {
        if (attempt >= JOIN_CODE_ATTEMPTS || !isUniqueViolation(error, 'crew_join_code_uq')) {
          throw error;
        }
      }
    }
  }
}
