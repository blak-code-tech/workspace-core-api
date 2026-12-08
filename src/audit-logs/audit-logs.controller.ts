import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Request,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { PlatformRole } from '@prisma/client';
import type { AuthenticatedPrincipal } from '../auth/auth.service';
import { AuditLogsService } from './audit-logs.service';
import { CreateAuditLogDto } from './dto/create-audit-log.dto';
import {
  AuditStatsQueryDto,
  QueryAuditLogsDto,
} from './dto/query-audit-logs.dto';

type AuditRequest = { user: AuthenticatedPrincipal };

function isAdmin(role: PlatformRole) {
  return role === PlatformRole.ADMIN || role === PlatformRole.SUPER_ADMIN;
}

@ApiBearerAuth()
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Post()
  create(@Body() data: CreateAuditLogDto, @Request() req: AuditRequest) {
    if (!isAdmin(req.user.role)) {
      throw new ForbiddenException('Only admins can create audit logs');
    }
    return this.auditLogsService.create(data);
  }

  @Get()
  findAll(@Query() query: QueryAuditLogsDto, @Request() req: AuditRequest) {
    if (!isAdmin(req.user.role)) {
      throw new ForbiddenException('Only admins can view all audit logs');
    }
    return this.auditLogsService.findAll(query);
  }

  @Get('user/:userId')
  findByUser(
    @Param('userId') userId: string,
    @Query() query: QueryAuditLogsDto,
    @Request() req: AuditRequest,
  ) {
    if (req.user.sub !== userId && !isAdmin(req.user.role)) {
      throw new ForbiddenException('You can only view your own audit logs');
    }
    return this.auditLogsService.findByUser(userId, query);
  }

  @Get('stats')
  getStats(@Query() query: AuditStatsQueryDto, @Request() req: AuditRequest) {
    if (!isAdmin(req.user.role)) {
      throw new ForbiddenException('Only admins can view audit log statistics');
    }
    return this.auditLogsService.getStats(query);
  }
}
