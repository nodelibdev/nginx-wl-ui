import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { promises as fs } from 'fs';
import { basename, dirname, join } from 'path';
import { isIP } from 'net';
import { NginxBridgeService, NginxResult } from '../nginx/nginx-bridge.service';

type Entry = { type: 'entry'; ip: string; value: string; note: string };
type Line = Entry | { type: 'raw'; text: string };

// Matches lines like: "1.2.3.4   0; # optional note"
const LINE_RE = /^\s*([0-9a-fA-F:.\/]+)\s+(\S+?)\s*;\s*(?:#\s*(.*))?$/;

function validIp(s: string): boolean {
  const parts = s.split('/');
  if (parts.length > 2) return false;
  const v = isIP(parts[0]);
  if (!v) return false;
  if (parts.length === 1) return true;
  if (!/^\d{1,3}$/.test(parts[1])) return false;
  return Number(parts[1]) <= (v === 4 ? 32 : 128);
}

@Injectable()
export class WhitelistService {
  private readonly file = process.env.WL_FILE || '/data/3rd-wl-ip';
  private readonly backupDir = process.env.BACKUP_DIR || '/backups';
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly nginx: NginxBridgeService) {}

  // Write to a temp file in the same directory, then rename (atomic on the same filesystem),
  // so nginx never reads a half-written file
  private async writeAtomic(content: string): Promise<void> {
    const tmp = join(dirname(this.file), `.${basename(this.file)}.${process.pid}.tmp`);
    await fs.writeFile(tmp, content);
    await fs.chmod(tmp, 0o664);
    await fs.rename(tmp, this.file);
  }

  async list(): Promise<Entry[]> {
    const lines = this.parse(await fs.readFile(this.file, 'utf8'));
    return lines.filter((l): l is Entry => l.type === 'entry');
  }

  add(ipRaw: string, noteRaw: string) {
    const ip = String(ipRaw || '').trim();
    // Strip characters that could break the nginx syntax
    const note = String(noteRaw || '').replace(/[\r\n;#]/g, ' ').trim().slice(0, 100);
    if (!validIp(ip)) throw new BadRequestException('Invalid IP/CIDR');
    return this.apply((lines) => {
      if (lines.some((l) => l.type === 'entry' && l.ip === ip)) {
        // nginx only warns on duplicate networks in geo, so check here
        throw new ConflictException('IP already exists');
      }
      lines.push({ type: 'entry', ip, value: '0', note });
    });
  }

  remove(ipRaw: string) {
    const ip = String(ipRaw || '').trim();
    return this.apply((lines) => {
      const i = lines.findIndex((l) => l.type === 'entry' && l.ip === ip);
      if (i < 0) throw new NotFoundException('IP not found');
      lines.splice(i, 1);
    });
  }

  private parse(text: string): Line[] {
    const rows = text.split('\n');
    if (rows[rows.length - 1] === '') rows.pop();
    return rows.map((l) => {
      const m = l.match(LINE_RE);
      return m
        ? { type: 'entry', ip: m[1], value: m[2], note: (m[3] || '').trim() }
        : { type: 'raw', text: l }; // Keep comments and unknown lines untouched
    });
  }

  private serialize(lines: Line[]): string {
    return (
      lines
        .map((l) =>
          l.type === 'raw'
            ? l.text
            : `${l.ip.padEnd(40)} ${l.value};${l.note ? ' # ' + l.note : ''}`,
        )
        .join('\n') + '\n'
    );
  }

  // Simple mutex: changes are applied one at a time
  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private apply(mutate: (lines: Line[]) => void): Promise<NginxResult> {
    return this.lock(async () => {
      const old = await fs.readFile(this.file, 'utf8');
      const lines = this.parse(old);
      mutate(lines);

      await fs.mkdir(this.backupDir, { recursive: true });
      await fs.writeFile(join(this.backupDir, `3rd-wl-ip.${Date.now()}`), old);

      await this.writeAtomic(this.serialize(lines));

      let result: NginxResult;
      try {
        result = await this.nginx.run('test');
      } catch (e) {
        await this.writeAtomic(old); // Roll back if the agent is unavailable
        throw e;
      }
      if (!result.ok) {
        await this.writeAtomic(old); // Roll back if nginx -t fails
        throw new UnprocessableEntityException({
          message: 'nginx -t failed, changes rolled back',
          output: result.output,
        });
      }
      return result;
    });
  }
}
