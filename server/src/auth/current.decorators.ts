import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Crew } from '../crews/crew.entity';
import type { Member } from '../crews/member.entity';
import type { MemberRequest, OwnerRequest } from './authenticated-request';

export const CurrentMember = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Member =>
    context.switchToHttp().getRequest<MemberRequest>().member,
);

export const OwnedCrew = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Crew =>
    context.switchToHttp().getRequest<OwnerRequest>().ownedCrew,
);
