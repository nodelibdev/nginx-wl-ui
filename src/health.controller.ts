import { Controller, Get } from '@nestjs/common';

// Unauthenticated endpoint used by the Docker HEALTHCHECK
@Controller('health')
export class HealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}
