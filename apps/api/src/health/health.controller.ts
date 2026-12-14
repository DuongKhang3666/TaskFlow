import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { HealthDto } from '@taskflow/shared';
import type { Response } from 'express';
import { ApiOk, R } from '../common/swagger/api-docs';
import { Public } from '../common/decorators/public';
import { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  @Get()
  @ApiOk(R.health)
  @ApiOk(R.healthDown, 503, 'Database unreachable')
  @ApiOperation({ summary: 'Liveness + database ping (Docker healthcheck, CD smoke test)' })
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthDto> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', db: 'ok', version: this.config.version };
    } catch {
      res.status(503);
      return { status: 'error', db: 'down' };
    }
  }
}
