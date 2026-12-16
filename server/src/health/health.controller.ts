import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';

@Controller('health')
@SkipThrottle()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly dataSource: DataSource) {}

  @Get()
  async check(): Promise<{ ok: true; db: 'up' }> {
    try {
      await this.dataSource.query('SELECT 1');
      return { ok: true, db: 'up' };
    } catch (error) {
      this.logger.warn({ err: error }, 'health check failed: database unreachable');
      throw new ServiceUnavailableException({ ok: false, db: 'down' });
    }
  }
}
