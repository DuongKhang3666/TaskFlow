import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AppConfigDto } from '@taskflow/shared';
import { ApiOk, R } from '../common/swagger/api-docs';
import { Public } from '../common/decorators/public';
import { AppConfig } from '../config/app-config';

@ApiTags('config')
@Public()
@Controller('config')
export class AppConfigController {
  constructor(private readonly config: AppConfig) {}

  @Get()
  @ApiOk(R.appConfig)
  @ApiOperation({ summary: 'Runtime feature flags read by the web app at startup (ADR-22)' })
  get(): AppConfigDto {
    return this.config.toPublicDto();
  }
}
