import { GatewayTimeoutException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { constants, promises as fs } from 'fs';
import { randomUUID } from 'crypto';
import { join } from 'path';

export interface NginxResult {
  ok: boolean;
  output: string;
}

/**
 * Sends commands to the host-side agent through a named pipe (FIFO)
 * and waits for the result file the agent writes back.
 */
@Injectable()
export class NginxBridgeService {
  private readonly dir = process.env.BRIDGE_DIR || '/bridge';
  private readonly timeoutMs = Number(process.env.BRIDGE_TIMEOUT_MS) || 30000;

  async run(action: 'test' | 'reload'): Promise<NginxResult> {
    const id = randomUUID();

    // O_NONBLOCK: if no agent is reading the FIFO, fail immediately with ENXIO instead of hanging
    let fh: fs.FileHandle;
    try {
      fh = await fs.open(join(this.dir, 'cmd'), constants.O_WRONLY | constants.O_NONBLOCK);
    } catch (e: any) {
      if (e.code === 'ENXIO' || e.code === 'ENOENT') {
        throw new ServiceUnavailableException('Host agent is not running');
      }
      throw e;
    }
    try {
      await fh.write(`${id} ${action}\n`);
    } finally {
      await fh.close();
    }

    // Poll for the result file: first line is the exit code, the rest is nginx output
    const resultFile = join(this.dir, 'results', id);
    const deadline = Date.now() + this.timeoutMs;
    while (Date.now() < deadline) {
      try {
        const raw = await fs.readFile(resultFile, 'utf8');
        await fs.unlink(resultFile).catch(() => undefined);
        const nl = raw.indexOf('\n');
        return { ok: Number(raw.slice(0, nl)) === 0, output: raw.slice(nl + 1).trim() };
      } catch (e: any) {
        if (e.code !== 'ENOENT') throw e;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new GatewayTimeoutException('Host agent did not respond');
  }
}
