import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { Repository } from 'typeorm';
import { hashToken } from '../common/tokens';
import { Crew } from '../crews/crew.entity';
import type { OwnerRequest } from './authenticated-request';
import { readBearerToken } from './bearer-token';

@Injectable()
export class OwnerAuthGuard implements CanActivate {
  constructor(@InjectRepository(Crew) private readonly crews: Repository<Crew>) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request<{ crewId?: string }>>();
    const token = readBearerToken(request);
    if (!token) {
      throw new UnauthorizedException();
    }
    const crew = await this.crews.findOneBy({ ownerTokenHash: hashToken(token) });
    if (!crew) {
      throw new UnauthorizedException();
    }
    if (crew.id !== request.params.crewId) {
      throw new ForbiddenException();
    }
    (request as unknown as OwnerRequest).ownedCrew = crew;
    return true;
  }
}
