import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Initial1797465600000 implements MigrationInterface {
  name = 'Initial1797465600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS postgis`);

    await queryRunner.query(`
      CREATE TABLE crew (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(60) NOT NULL,
        join_code char(6) NOT NULL CONSTRAINT crew_join_code_uq UNIQUE,
        owner_token_hash char(64) NOT NULL CONSTRAINT crew_owner_token_hash_uq UNIQUE,
        locked boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE member (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        crew_id uuid NOT NULL REFERENCES crew (id) ON DELETE CASCADE,
        name varchar(40) NOT NULL,
        colour char(7) NOT NULL CHECK (colour ~ '^#[0-9A-F]{6}$'),
        device_id uuid NOT NULL,
        token_hash char(64) NOT NULL CONSTRAINT member_token_hash_uq UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT member_crew_device_uq UNIQUE (crew_id, device_id)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE point (
        member_id uuid NOT NULL REFERENCES member (id) ON DELETE CASCADE,
        seq bigint NOT NULL CHECK (seq >= 1),
        recorded_at timestamptz NOT NULL,
        received_at timestamptz NOT NULL DEFAULT now(),
        lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
        lon double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
        altitude double precision NOT NULL,
        speed real CHECK (speed >= 0),
        course real CHECK (course BETWEEN 0 AND 360),
        h_accuracy real NOT NULL CHECK (h_accuracy >= 0),
        v_accuracy real CHECK (v_accuracy >= 0),
        geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED,
        PRIMARY KEY (member_id, seq)
      )
    `);
    await queryRunner.query(`CREATE INDEX point_member_recorded_at_idx ON point (member_id, recorded_at)`);

    await queryRunner.query(`
      CREATE TABLE ski_area (
        id text PRIMARY KEY,
        name text,
        country char(2),
        geog geography(Geometry, 4326) NOT NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX ski_area_geog_idx ON ski_area USING gist (geog)`);

    await queryRunner.query(`
      CREATE TABLE piste_feature (
        id text PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('run', 'lift')),
        name text,
        difficulty text CHECK (difficulty IN ('novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'extreme')),
        lift_type text,
        geog geography(Geometry, 4326) NOT NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX piste_feature_geog_idx ON piste_feature USING gist (geog)`);

    await queryRunner.query(`
      CREATE TABLE piste_feature_ski_area (
        piste_feature_id text NOT NULL REFERENCES piste_feature (id) ON DELETE CASCADE,
        ski_area_id text NOT NULL REFERENCES ski_area (id) ON DELETE CASCADE,
        PRIMARY KEY (piste_feature_id, ski_area_id)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX piste_feature_ski_area_ski_area_idx ON piste_feature_ski_area (ski_area_id)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE piste_feature_ski_area`);
    await queryRunner.query(`DROP TABLE piste_feature`);
    await queryRunner.query(`DROP TABLE ski_area`);
    await queryRunner.query(`DROP TABLE point`);
    await queryRunner.query(`DROP TABLE member`);
    await queryRunner.query(`DROP TABLE crew`);
  }
}
