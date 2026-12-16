import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Member } from '../crews/member.entity';
import { bigintToNumber } from '../database/transformers';

@Entity({ name: 'point' })
@Index('point_member_recorded_at_idx', ['memberId', 'recordedAt'])
export class Point {
  @PrimaryColumn({ name: 'member_id', type: 'uuid' })
  memberId!: string;

  @PrimaryColumn({ type: 'bigint', transformer: bigintToNumber })
  seq!: number;

  @ManyToOne(() => Member, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'member_id' })
  member!: Member;

  @Column({ name: 'recorded_at', type: 'timestamptz' })
  recordedAt!: Date;

  @Column({ name: 'received_at', type: 'timestamptz', default: () => 'now()' })
  receivedAt!: Date;

  @Column({ type: 'double precision' })
  lat!: number;

  @Column({ type: 'double precision' })
  lon!: number;

  @Column({ type: 'double precision' })
  altitude!: number;

  @Column({ type: 'real', nullable: true })
  speed!: number | null;

  @Column({ type: 'real', nullable: true })
  course!: number | null;

  @Column({ name: 'h_accuracy', type: 'real' })
  hAccuracy!: number;

  @Column({ name: 'v_accuracy', type: 'real', nullable: true })
  vAccuracy!: number | null;

  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    generatedType: 'STORED',
    asExpression: 'ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography',
    select: false,
    insert: false,
    update: false,
  })
  geog!: unknown;
}
