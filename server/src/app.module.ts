import { DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { ENV, type Env } from './config/env';
import { loggerParams } from './config/logger';
import { databaseOptions } from './database/database-options';
import { HealthModule } from './health/health.module';

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        LoggerModule.forRoot(loggerParams(env)),
        TypeOrmModule.forRoot({ ...databaseOptions(env), migrationsRun: true }),
        HealthModule,
      ],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}
