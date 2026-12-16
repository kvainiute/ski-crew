import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { Repository } from 'typeorm';
import { hashToken } from '../common/tokens';
import { Member } from '../crews/member.entity';
import type { MemberRequest } from './authenticated-request';
import { readBearerToken } from './bearer-token';

@Injectable()
export class MemberAuthGuard implements CanActivate {
  constructor(@InjectRepository(Member) private readonly members: Repository<Member>) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = readBearerToken(request);
    if (!token) {
      throw new UnauthorizedException();
    }
    const member = await this.members.findOneBy({ tokenHash: hashToken(token) });
    if (!member) {
      throw new UnauthorizedException();
    }
    (request as MemberRequest).member = member;
    return true;
  }
}
