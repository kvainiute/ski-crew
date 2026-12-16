import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity({ name: 'ski_area' })
export class SkiArea {
  @PrimaryColumn({ type: 'text' })
  id!: string;

  @Column({ type: 'text', nullable: true })
  name!: string | null;

  @Column({ type: 'char', length: 2, nullable: true })
  country!: string | null;

  @Index('ski_area_geog_idx', { spatial: true })
  @Column({ type: 'geography', srid: 4326, select: false })
  geog!: unknown;
}
