import { Body, Controller, Delete, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { BearerGuard } from '../auth/bearer.guard';
import { WhitelistService } from './whitelist.service';
import { NginxBridgeService } from '../nginx/nginx-bridge.service';

@Controller()
@UseGuards(BearerGuard)
export class WhitelistController {
  constructor(
    private readonly wl: WhitelistService,
    private readonly nginx: NginxBridgeService,
  ) {}

  @Get('entries')
  list() {
    return this.wl.list();
  }

  @Post('entries')
  async add(@Body() body: { ip: string; note?: string }) {
    const t = await this.wl.add(body?.ip, body?.note ?? '');
    return { ok: true, output: t.output };
  }

  @Delete('entries')
  async remove(@Query('ip') ip: string) {
    const t = await this.wl.remove(ip);
    return { ok: true, output: t.output };
  }

  @Post('test')
  @HttpCode(200)
  test() {
    return this.nginx.run('test');
  }

  @Post('reload')
  @HttpCode(200)
  reload() {
    // The host agent always runs nginx -t before reloading
    return this.nginx.run('reload');
  }
}
