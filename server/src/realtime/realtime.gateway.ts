import type { IncomingMessage } from 'node:http';
import { Inject, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectRepository } from '@nestjs/typeorm';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Repository } from 'typeorm';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { clientIp } from '../common/client-ip';
import { hashToken } from '../common/tokens';
import { ENV, type Env } from '../config/env';
import { CrewEvents, type MemberEvent, type MemberJoinedEvent } from '../crews/crew-events';
import { Member } from '../crews/member.entity';
import { PointsService } from '../points/points.service';
import { INVALID_JSON_EVENT, UNKNOWN_TYPE_EVENT } from './message-parser';
import { CloseCode, type ErrorCode, HelloSchema, PointsSchema, type ServerMessage } from './protocol';

const HELLO_TIMEOUT_MS = 10_000;
const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS = 30_000;
const MAX_MESSAGES_PER_SECOND = 20;
const MAX_CONNECTIONS_PER_IP = 20;
const LATE_AFTER_MS = 30_000;

interface ConnectionState {
  ip: string;
  member: { id: string; crewId: string } | null;
  helloTimer: NodeJS.Timeout;
  lastPongAt: number;
  windowStartedAt: number;
  messagesInWindow: number;
}

// The HTTP throttler guard is global but only understands HTTP requests; WebSocket limits live here.
@SkipThrottle()
@WebSocketGateway({ path: '/ws' })
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnApplicationShutdown
{
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly connections = new Map<WebSocket, ConnectionState>();
  private readonly connectionsPerIp = new Map<string, number>();
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @InjectRepository(Member) private readonly members: Repository<Member>,
    private readonly points: PointsService,
    private readonly crewEvents: CrewEvents,
  ) {}

  afterInit(): void {
    this.heartbeat = setInterval(() => this.checkHeartbeats(), PING_INTERVAL_MS);
    this.crewEvents.on('memberJoined', (event) => this.onMemberJoined(event));
    this.crewEvents.on('memberLeft', (event) => this.onMemberLeft(event));
    this.crewEvents.on('memberTokenReplaced', (event) => this.onMemberTokenReplaced(event));
  }

  onApplicationShutdown(): void {
    clearInterval(this.heartbeat);
  }

  handleConnection(socket: WebSocket, request: IncomingMessage): void {
    const ip = clientIp(request, this.env.TRUST_PROXY_HOPS);
    const openFromIp = (this.connectionsPerIp.get(ip) ?? 0) + 1;
    this.connectionsPerIp.set(ip, openFromIp);

    const now = Date.now();
    const state: ConnectionState = {
      ip,
      member: null,
      helloTimer: setTimeout(() => socket.close(CloseCode.HelloTimeout, 'hello timeout'), HELLO_TIMEOUT_MS),
      lastPongAt: now,
      windowStartedAt: now,
      messagesInWindow: 0,
    };
    this.connections.set(socket, state);

    if (openFromIp > MAX_CONNECTIONS_PER_IP) {
      this.logger.warn({ openFromIp }, 'ws connection refused: too many from one ip');
      socket.close(CloseCode.RateLimited, 'too many connections');
      return;
    }

    socket.on('pong', () => {
      state.lastPongAt = Date.now();
    });
    socket.on('message', () => this.countMessage(socket, state));
  }

  handleDisconnect(socket: WebSocket): void {
    const state = this.connections.get(socket);
    if (!state) {
      return;
    }
    clearTimeout(state.helloTimer);
    this.connections.delete(socket);
    const remaining = (this.connectionsPerIp.get(state.ip) ?? 1) - 1;
    if (remaining > 0) {
      this.connectionsPerIp.set(state.ip, remaining);
    } else {
      this.connectionsPerIp.delete(state.ip);
    }
    if (state.member) {
      this.logger.log({ memberId: state.member.id, crewId: state.member.crewId }, 'ws disconnected');
    }
  }

  @SubscribeMessage('hello')
  async onHello(@ConnectedSocket() socket: WebSocket, @MessageBody() body: unknown): Promise<void> {
    const state = this.connections.get(socket);
    if (!state) return;
    if (state.member) {
      this.sendError(socket, 'already_authenticated', 'hello was already accepted');
      return;
    }
    const parsed = HelloSchema.safeParse(body);
    if (!parsed.success) {
      this.sendError(socket, 'invalid_message', z.prettifyError(parsed.error));
      return;
    }

    try {
      const member = await this.members.findOneBy({ tokenHash: hashToken(parsed.data.token) });
      if (!member) {
        this.logger.warn('ws hello rejected: bad token');
        this.sendError(socket, 'bad_token', 'unknown or replaced token');
        socket.close(CloseCode.BadToken, 'bad token');
        return;
      }

      clearTimeout(state.helloTimer);
      state.member = { id: member.id, crewId: member.crewId };
      const context = { memberId: member.id, crewId: member.crewId, appVersion: parsed.data.appVersion };

      const [lastStoredSeq, members] = await Promise.all([
        this.points.lastStoredSeq(member.id),
        this.points.snapshot(member.crewId),
      ]);
      const serverTime = new Date().toISOString();
      this.send(socket, {
        type: 'welcome',
        memberId: member.id,
        crewId: member.crewId,
        serverTime,
        lastStoredSeq,
      });
      this.send(socket, { type: 'snapshot', serverTime, members });
      this.logger.log({ ...context, lastStoredSeq }, 'ws hello accepted');
    } catch (error) {
      this.logger.error({ err: error }, 'ws hello failed');
      this.sendError(socket, 'internal', 'hello failed');
    }
  }

  @SubscribeMessage('points')
  async onPoints(@ConnectedSocket() socket: WebSocket, @MessageBody() body: unknown): Promise<void> {
    const member = this.connections.get(socket)?.member;
    if (!member) {
      this.sendError(socket, 'not_authenticated', 'send hello first');
      return;
    }
    const context = { memberId: member.id, crewId: member.crewId };
    const parsed = PointsSchema.safeParse(body);
    if (!parsed.success) {
      const message = z.prettifyError(parsed.error);
      this.logger.warn({ ...context, validation: message }, 'ws points rejected: invalid');
      this.sendError(socket, 'invalid_message', message);
      return;
    }

    const batch = parsed.data.points;
    const fromSeq = batch[0]?.seq ?? 0;
    const toSeq = batch[batch.length - 1]?.seq ?? 0;
    try {
      const receivedAt = Date.now();
      const inserted = await this.points.insertBatch(member.id, batch);
      this.send(socket, { type: 'ack', upToSeq: toSeq });

      const newest = inserted[inserted.length - 1];
      const late = newest !== undefined && Date.parse(newest.recordedAt) < receivedAt - LATE_AFTER_MS;
      if (inserted.length > 0) {
        this.broadcast(
          member.crewId,
          {
            type: 'update',
            memberId: member.id,
            late,
            points: inserted.map(({ recordedAt, lat, lon, alt, speed }) => ({ recordedAt, lat, lon, alt, speed })),
          },
          member.id,
        );
      }
      this.logger.log(
        { ...context, fromSeq, toSeq, received: batch.length, inserted: inserted.length, late },
        'ws points stored',
      );
    } catch (error) {
      this.logger.error({ ...context, fromSeq, toSeq, err: error }, 'ws points failed');
      this.sendError(socket, 'internal', 'points could not be stored');
    }
  }

  @SubscribeMessage(INVALID_JSON_EVENT)
  onInvalidJson(@ConnectedSocket() socket: WebSocket): void {
    this.logger.warn(this.contextOf(socket), 'ws frame rejected: invalid json');
    this.sendError(socket, 'invalid_json', 'frame is not valid JSON');
  }

  @SubscribeMessage(UNKNOWN_TYPE_EVENT)
  onUnknownType(@ConnectedSocket() socket: WebSocket): void {
    this.logger.warn(this.contextOf(socket), 'ws message rejected: unknown type');
    this.sendError(socket, 'unknown_type', 'type is missing or not recognised');
  }

  private onMemberJoined(event: MemberJoinedEvent): void {
    this.broadcast(event.crewId, {
      type: 'member_joined',
      memberId: event.memberId,
      name: event.name,
      colour: event.colour,
    });
  }

  private onMemberLeft(event: MemberEvent): void {
    this.closeMemberSockets(event.memberId, CloseCode.Removed, 'member left the crew');
    this.broadcast(event.crewId, { type: 'member_left', memberId: event.memberId });
  }

  private onMemberTokenReplaced(event: MemberEvent): void {
    this.closeMemberSockets(event.memberId, CloseCode.TokenReplaced, 'token replaced');
  }

  private countMessage(socket: WebSocket, state: ConnectionState): void {
    const now = Date.now();
    if (now - state.windowStartedAt >= 1_000) {
      state.windowStartedAt = now;
      state.messagesInWindow = 0;
    }
    state.messagesInWindow += 1;
    if (state.messagesInWindow > MAX_MESSAGES_PER_SECOND && socket.readyState === WebSocket.OPEN) {
      this.logger.warn(this.contextOf(socket), 'ws connection closed: message rate exceeded');
      socket.close(CloseCode.RateLimited, 'too many messages');
    }
  }

  private checkHeartbeats(): void {
    const now = Date.now();
    for (const [socket, state] of this.connections) {
      if (now - state.lastPongAt > PONG_TIMEOUT_MS) {
        this.logger.warn(this.contextOf(socket), 'ws connection terminated: no pong');
        socket.terminate();
      } else if (socket.readyState === WebSocket.OPEN) {
        socket.ping();
      }
    }
  }

  private closeMemberSockets(memberId: string, code: number, reason: string): void {
    for (const [socket, state] of this.connections) {
      if (state.member?.id === memberId) {
        socket.close(code, reason);
      }
    }
  }

  private broadcast(crewId: string, message: ServerMessage, exceptMemberId?: string): void {
    const payload = JSON.stringify(message);
    for (const [socket, state] of this.connections) {
      if (state.member?.crewId === crewId && state.member.id !== exceptMemberId) {
        this.sendRaw(socket, payload);
      }
    }
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    this.sendRaw(socket, JSON.stringify(message));
  }

  private sendRaw(socket: WebSocket, payload: string): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(payload);
    }
  }

  private sendError(socket: WebSocket, code: ErrorCode, message: string): void {
    this.send(socket, { type: 'error', code, message });
  }

  private contextOf(socket: WebSocket): { memberId?: string; crewId?: string } {
    const member = this.connections.get(socket)?.member;
    return member ? { memberId: member.id, crewId: member.crewId } : {};
  }
}
