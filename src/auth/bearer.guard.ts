import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';

@Injectable()
export class BearerGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const header = String(ctx.switchToHttp().getRequest().headers['authorization'] || '');
    const expected = `Bearer ${process.env.API_TOKEN}`;
    const a = Buffer.from(header);
    const b = Buffer.from(expected);
    // Constant-time comparison to avoid timing attacks
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    return true;
  }
}
