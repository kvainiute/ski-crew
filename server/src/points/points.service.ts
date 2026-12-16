import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, type Repository } from 'typeorm';
import { Member } from '../crews/member.entity';
import type { LatestPoint, PointIn, SnapshotMember, TrailPoint, UpdatePoint } from '../realtime/protocol';
import { Point } from './point.entity';

const TRAIL_WINDOW_MS = 30 * 60_000;

export interface StoredPoint extends UpdatePoint {
  seq: number;
}

@Injectable()
export class PointsService {
  constructor(
    @InjectRepository(Point) private readonly points: Repository<Point>,
    @InjectRepository(Member) private readonly members: Repository<Member>,
  ) {}

  async lastStoredSeq(memberId: string): Promise<number> {
    const max = await this.points.maximum('seq', { memberId });
    return Number(max ?? 0);
  }

  async insertBatch(memberId: string, batch: PointIn[]): Promise<StoredPoint[]> {
    const result = await this.points
      .createQueryBuilder()
      .insert()
      .values(
        batch.map((p) => ({
          memberId,
          seq: p.seq,
          recordedAt: new Date(p.recordedAt),
          lat: p.lat,
          lon: p.lon,
          altitude: p.alt,
          speed: p.speed,
          course: p.course,
          hAccuracy: p.hAcc,
          vAccuracy: p.vAcc,
        })),
      )
      .orIgnore()
      .returning(['seq'])
      .updateEntity(false)
      .execute();

    const insertedSeqs = (result.raw as { seq: string }[]).map((row) => Number(row.seq));
    if (insertedSeqs.length === 0) {
      return [];
    }
    const inserted = await this.points.find({
      where: { memberId, seq: In(insertedSeqs) },
      order: { recordedAt: 'ASC' },
    });
    return inserted.map((point) => ({ seq: point.seq, ...toUpdatePoint(point) }));
  }

  async snapshot(crewId: string): Promise<SnapshotMember[]> {
    const [members, latest] = await Promise.all([
      this.members.find({ where: { crewId }, order: { createdAt: 'ASC' } }),
      this.points
        .createQueryBuilder('point')
        .innerJoin('point.member', 'member')
        .where('member.crewId = :crewId', { crewId })
        .distinctOn(['point.memberId'])
        .orderBy('point.memberId')
        .addOrderBy('point.recordedAt', 'DESC')
        .addOrderBy('point.seq', 'DESC')
        .getMany(),
    ]);

    const latestByMember = new Map(latest.map((point) => [point.memberId, point]));
    const trails = await Promise.all(
      members.map((member) => {
        const last = latestByMember.get(member.id);
        return last ? this.trail(member.id, last.recordedAt) : Promise.resolve([]);
      }),
    );

    return members.map((member, i) => {
      const last = latestByMember.get(member.id);
      return {
        memberId: member.id,
        name: member.name,
        colour: member.colour,
        latest: last ? toLatestPoint(last) : null,
        trail: trails[i] ?? [],
        activity: null,
      };
    });
  }

  private async trail(memberId: string, until: Date): Promise<TrailPoint[]> {
    const points = await this.points.find({
      select: { recordedAt: true, lat: true, lon: true, altitude: true },
      where: { memberId, recordedAt: Between(new Date(until.getTime() - TRAIL_WINDOW_MS), until) },
      order: { recordedAt: 'ASC' },
    });
    return points.map(toTrailPoint);
  }
}

function toTrailPoint(point: Point): TrailPoint {
  return { recordedAt: point.recordedAt.toISOString(), lat: point.lat, lon: point.lon, alt: point.altitude };
}

function toUpdatePoint(point: Point): UpdatePoint {
  return { ...toTrailPoint(point), speed: point.speed };
}

function toLatestPoint(point: Point): LatestPoint {
  return { seq: point.seq, ...toUpdatePoint(point), course: point.course };
}
