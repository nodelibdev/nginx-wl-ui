import { Module } from '@nestjs/common';
import { WhitelistController } from './whitelist/whitelist.controller';
import { WhitelistService } from './whitelist/whitelist.service';
import { NginxBridgeService } from './nginx/nginx-bridge.service';
import { HealthController } from './health.controller';

@Module({
  controllers: [WhitelistController, HealthController],
  providers: [WhitelistService, NginxBridgeService],
})
export class AppModule {}
