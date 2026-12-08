import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service';

const PROBE_TIMEOUT_MS = 1_000;

@Injectable()
export class DatabaseHealthIndicator {
  private pendingQuery?: Promise<boolean>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly indicators: HealthIndicatorService,
  ) {}

  async check() {
    const result = this.indicators.check('database');
    // Reuse a timed-out query until it settles because Prisma cannot cancel it here.
    const query = (this.pendingQuery ??= this.queryDatabase().finally(() => {
      this.pendingQuery = undefined;
    }));
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<false>((resolve) => {
      timeout = setTimeout(() => resolve(false), PROBE_TIMEOUT_MS);
    });

    try {
      return (await Promise.race([query, deadline]))
        ? result.up()
        : result.down();
    } finally {
      clearTimeout(timeout);
    }
  }

  private async queryDatabase(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
