import { Column, Entity, Index, JoinTable, ManyToMany, PrimaryColumn } from 'typeorm';
import { SkiArea } from './ski-area.entity';

export type PisteKind = 'run' | 'lift';

export type RunDifficulty =
  | 'novice'
  | 'easy'
  | 'intermediate'
  | 'advanced'
  | 'expert'
  | 'freeride'
  | 'extreme';

@Entity({ name: 'piste_feature' })
export class PisteFeature {
  @PrimaryColumn({ type: 'text' })
  id!: string;

  @Column({ type: 'text' })
  kind!: PisteKind;

  @Column({ type: 'text', nullable: true })
  name!: string | null;

  @Column({ type: 'text', nullable: true })
  difficulty!: RunDifficulty | null;

  @Column({ name: 'lift_type', type: 'text', nullable: true })
  liftType!: string | null;

  @Index('piste_feature_geog_idx', { spatial: true })
  @Column({ type: 'geography', srid: 4326, select: false })
  geog!: unknown;

  // OpenSkiMap assigns a feature to every ski area it belongs to; overlapping areas share runs and lifts.
  @ManyToMany(() => SkiArea)
  @JoinTable({
    name: 'piste_feature_ski_area',
    joinColumn: { name: 'piste_feature_id' },
    inverseJoinColumn: { name: 'ski_area_id' },
  })
  skiAreas!: SkiArea[];
}
