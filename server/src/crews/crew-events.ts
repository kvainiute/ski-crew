import { EventEmitter } from 'node:events';
import { Injectable } from '@nestjs/common';

export interface MemberJoinedEvent {
  crewId: string;
  memberId: string;
  name: string;
  colour: string;
}

export interface MemberEvent {
  crewId: string;
  memberId: string;
}

interface CrewEventMap {
  memberJoined: [MemberJoinedEvent];
  memberLeft: [MemberEvent];
  memberTokenReplaced: [MemberEvent];
}

@Injectable()
export class CrewEvents extends EventEmitter<CrewEventMap> {}
