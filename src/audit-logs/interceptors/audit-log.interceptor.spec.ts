/* eslint-disable @typescript-eslint/unbound-method -- Controller methods are passed as handler references to Nest. */
import { BadRequestException, Logger } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { lastValueFrom, of, throwError } from 'rxjs';
import { AuthController } from '../../auth/auth.controller';
import { DocumentsController } from '../../documents/documents.controller';
import { TeamsController } from '../../teams/teams.controller';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogsService } from '../audit-logs.service';
import type { CreateAuditLogDto } from '../dto/create-audit-log.dto';
import { AuditAction } from '../enums/audit-action.enum';
import { AuditLogInterceptor } from './audit-log.interceptor';

describe('AuditLogInterceptor', () => {
  const create = jest.fn<Promise<void>, [{ data: CreateAuditLogDto }]>();
  const userId = randomUUID();
  let interceptor: AuditLogInterceptor;

  beforeEach(async () => {
    create.mockReset().mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      providers: [
        AuditLogInterceptor,
        AuditLogsService,
        { provide: PrismaService, useValue: { auditLog: { create } } },
      ],
    }).compile();
    interceptor = module.get(AuditLogInterceptor);
  });

  it.each([
    [new BadRequestException('private validation details'), 400],
    [new Error('private database details'), 500],
  ])(
    'stores only the HTTP status for handler failures',
    async (error, httpStatus) => {
      const context = new ExecutionContextHost(
        [
          {
            user: { sub: userId },
            body: { id: randomUUID(), content: 'private' },
          },
          {},
        ],
        DocumentsController,
        DocumentsController.prototype.updateDocument,
      );

      const result = interceptor.intercept(context, {
        handle: () => throwError(() => error),
      });

      await expect(lastValueFrom(result)).rejects.toBe(error);
      expect(create).toHaveBeenCalledTimes(1);
      expect(create.mock.calls[0][0].data).toStrictEqual({
        userId,
        action: AuditAction.UPDATE_DOCUMENT,
        entityType: 'Document',
        entityId: undefined,
        ipAddress: undefined,
        meta: { outcome: 'failure', httpStatus },
      });
    },
  );

  it('preserves successful responses when the audit write fails', async () => {
    const warning = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    try {
      create.mockRejectedValue(new Error('private connection details'));
      const context = new ExecutionContextHost(
        [{ user: { sub: userId } }, { statusCode: 201 }],
        TeamsController,
        TeamsController.prototype.createTeam,
      );
      const team = { id: randomUUID() };

      const result = interceptor.intercept(context, { handle: () => of(team) });

      await expect(lastValueFrom(result)).resolves.toBe(team);
      expect(warning.mock.calls).toEqual([
        ['Could not write automatic audit event CREATE_TEAM'],
      ]);
    } finally {
      warning.mockRestore();
    }
  });

  it.each([
    [AuthController, AuthController.prototype.signIn, 'POST', undefined],
    [AuthController, AuthController.prototype.signUp, 'POST', undefined],
    [AuthController, AuthController.prototype.refreshToken, 'POST', undefined],
    [
      DocumentsController,
      DocumentsController.prototype.getDocumentById,
      'HEAD',
      userId,
    ],
    [
      TeamsController,
      TeamsController.prototype.getTeamsByUserId,
      'GET',
      userId,
    ],
    [TeamsController, TeamsController.prototype.createTeam, 'POST', undefined],
  ])(
    'skips unauthenticated or untracked requests',
    async (controller, handler, method, actor) => {
      const context = new ExecutionContextHost(
        [{ user: actor ? { sub: actor } : undefined, method }, {}],
        controller,
        handler,
      );

      const result = interceptor.intercept(context, {
        handle: () => of({ id: randomUUID() }),
      });

      await lastValueFrom(result);
      expect(create).not.toHaveBeenCalled();
    },
  );
});
