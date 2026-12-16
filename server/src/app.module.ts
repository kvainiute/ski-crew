import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { ENV, type Env } from './config/env';
import { loggerParams } from './config/logger';
import { CrewsModule } from './crews/crews.module';
import { databaseOptions } from './database/database-options';
import { HealthModule } from './health/health.module';
import { RealtimeModule } from './realtime/realtime.module';

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        LoggerModule.forRoot(loggerParams(env)),
        TypeOrmModule.forRoot({ ...databaseOptions(env), migrationsRun: true }),
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 60 }]),
        HealthModule,
        CrewsModule,
        RealtimeModule,
      ],
      providers: [
        { provide: ENV, useValue: env },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
      exports: [ENV],
    };
  }
}
