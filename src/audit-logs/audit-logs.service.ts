import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { isIP } from 'node:net';
import { paginate } from '../common/pagination/pagination.helper';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAuditLogDto } from './dto/create-audit-log.dto';
import {
  type AuditStatsQueryDto,
  QueryAuditLogsDto,
} from './dto/query-audit-logs.dto';
import { AuditAction } from './enums/audit-action.enum';

export type AutomaticAuditEvent = Omit<CreateAuditLogDto, 'meta'> & {
  meta: { outcome: 'success' | 'failure'; httpStatus: number };
};

function auditFilter(query: AuditStatsQueryDto): Prisma.AuditLogWhereInput {
  const { userId, startDate, endDate } = query;
  return {
    userId,
    createdAt:
      startDate || endDate
        ? {
            gte: startDate ? new Date(startDate) : undefined,
            lte: endDate ? new Date(endDate) : undefined,
          }
        : undefined,
  };
}

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(private readonly prismaService: PrismaService) {}

  create({
    userId,
    action,
    entityType,
    entityId,
    ipAddress,
    meta,
  }: CreateAuditLogDto) {
    return this.prismaService.auditLog.create({
      data: { userId, action, entityType, entityId, ipAddress, meta },
    });
  }

  async recordAutomatic(event: AutomaticAuditEvent): Promise<void> {
    const { action, userId, entityType, entityId, ipAddress, meta } = event;
    try {
      await this.create({
        action,
        userId,
        entityType,
        entityId,
        ipAddress: ipAddress && isIP(ipAddress) ? ipAddress : undefined,
        meta: { outcome: meta.outcome, httpStatus: meta.httpStatus },
      });
    } catch {
      this.logger.warn(`Could not write automatic audit event ${action}`);
    }
  }

  findAll(query: QueryAuditLogsDto) {
    const {
      action,
      entityType,
      entityId,
      cursor,
      direction,
      limit = 50,
    } = query;
    const where: Prisma.AuditLogWhereInput = {
      ...auditFilter(query),
      action,
      entityType,
      entityId,
    };

    return paginate(
      ({ filter, orderBy, take }) =>
        this.prismaService.auditLog.findMany({
          where: { AND: [where, filter] },
          orderBy,
          take,
        }),
      cursor,
      limit,
      direction,
    );
  }

  findByUser(userId: string, queryDto: QueryAuditLogsDto) {
    return this.findAll({ ...queryDto, userId });
  }

  findByAction(action: AuditAction, queryDto: QueryAuditLogsDto) {
    return this.findAll({ ...queryDto, action });
  }

  async getStats(query: AuditStatsQueryDto) {
    const where = auditFilter(query);
    const [total, actionCounts] = await Promise.all([
      this.prismaService.auditLog.count({ where }),
      this.prismaService.auditLog.groupBy({
        by: ['action'],
        where,
        _count: { action: true },
      }),
    ]);

    const actionStats = Object.fromEntries(
      actionCounts.map(({ action, _count }) => [action, _count.action]),
    );

    return { total, actionStats };
  }
}
