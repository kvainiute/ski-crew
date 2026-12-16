import type { DataSourceOptions } from 'typeorm';
import type { Env } from '../config/env';
import { Crew } from '../crews/crew.entity';
import { Member } from '../crews/member.entity';
import { Point } from '../points/point.entity';
import { PisteFeature } from '../resorts/piste-feature.entity';
import { SkiArea } from '../resorts/ski-area.entity';
import { Initial1797465600000 } from './migrations/1797465600000-initial';

export function databaseOptions(env: Env): DataSourceOptions {
  return {
    type: 'postgres',
    url: env.DATABASE_URL,
    entities: [Crew, Member, Point, SkiArea, PisteFeature],
    migrations: [Initial1797465600000],
    migrationsTransactionMode: 'each',
    synchronize: false,
  };
}
