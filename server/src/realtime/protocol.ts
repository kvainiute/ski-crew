import { z } from 'zod';

export const MAX_POINTS_PER_BATCH = 200;
const FUTURE_TOLERANCE_MS = 5 * 60_000;

export const PointInSchema = z.object({
  seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  recordedAt: z.iso
    .datetime()
    .refine((value) => Date.parse(value) <= Date.now() + FUTURE_TOLERANCE_MS, {
      message: 'recordedAt is more than 5 minutes in the future',
    }),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  alt: z.number().min(-500).max(9000),
  speed: z.number().min(0).max(100).nullable(),
  course: z.number().min(0).max(360).nullable(),
  hAcc: z.number().min(0),
  vAcc: z.number().min(0).nullable(),
});
export type PointIn = z.infer<typeof PointInSchema>;

export const HelloSchema = z.object({
  type: z.literal('hello'),
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  appVersion: z.string().min(1).max(32),
});
export type Hello = z.infer<typeof HelloSchema>;

export const PointsSchema = z
  .object({
    type: z.literal('points'),
    points: z.array(PointInSchema).min(1).max(MAX_POINTS_PER_BATCH),
  })
  .refine((msg) => msg.points.every((p, i, all) => i === 0 || p.seq > (all[i - 1]?.seq ?? 0)), {
    message: 'points must be in strictly increasing seq order',
    path: ['points'],
  });
export type Points = z.infer<typeof PointsSchema>;

export type ErrorCode =
  | 'bad_token'
  | 'not_authenticated'
  | 'already_authenticated'
  | 'invalid_json'
  | 'unknown_type'
  | 'invalid_message'
  | 'internal';

export interface LatestPoint {
  seq: number;
  recordedAt: string;
  lat: number;
  lon: number;
  alt: number;
  speed: number | null;
  course: number | null;
}

export interface TrailPoint {
  recordedAt: string;
  lat: number;
  lon: number;
  alt: number;
}

export interface UpdatePoint extends TrailPoint {
  speed: number | null;
}

export interface Activity {
  kind: 'run' | 'lift';
  name: string | null;
  difficulty: string | null;
}

export interface SnapshotMember {
  memberId: string;
  name: string;
  colour: string;
  latest: LatestPoint | null;
  trail: TrailPoint[];
  activity: Activity | null;
}

export type ServerMessage =
  | { type: 'welcome'; memberId: string; crewId: string; serverTime: string; lastStoredSeq: number }
  | { type: 'ack'; upToSeq: number }
  | { type: 'snapshot'; serverTime: string; members: SnapshotMember[] }
  | { type: 'update'; memberId: string; late: boolean; points: UpdatePoint[] }
  | { type: 'activity'; memberId: string; activity: Activity | null }
  | { type: 'member_joined'; memberId: string; name: string; colour: string }
  | { type: 'member_left'; memberId: string }
  | { type: 'error'; code: ErrorCode; message: string };

export const CloseCode = {
  BadToken: 4401,
  Removed: 4403,
  HelloTimeout: 4408,
  TokenReplaced: 4409,
  RateLimited: 4429,
} as const;
