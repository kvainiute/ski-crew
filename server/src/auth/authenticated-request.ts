import type { Request } from 'express';
import type { Crew } from '../crews/crew.entity';
import type { Member } from '../crews/member.entity';

export interface MemberRequest extends Request {
  member: Member;
}

export interface OwnerRequest extends Request {
  ownedCrew: Crew;
}
