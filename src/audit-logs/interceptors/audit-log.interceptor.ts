import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request, Response } from 'express';
import { type Observable, tap } from 'rxjs';
import { AuditLogsService } from '../audit-logs.service';
import { auditedHandlers } from './audited-handlers';

type AuditRequest = Omit<Request, 'body'> & {
  user?: { sub?: unknown };
  body: unknown;
};

function readUuid(value: unknown, field: 'id' | 'teamId'): string | undefined {
  if (typeof value !== 'object' || value === null || !(field in value)) {
    return undefined;
  }

  const id: unknown = value[field];
  return typeof id === 'string' && isUUID(id) ? id : undefined;
}

@Injectable()
export class AuditLogInterceptor implements NestInterceptor<unknown, unknown> {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<unknown> {
    const handler = auditedHandlers.get(context.getHandler());
    if (context.getType() !== 'http' || !handler) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<AuditRequest>();
    const userId = request.user?.sub;
    if (typeof userId !== 'string' || !userId || request.method === 'HEAD') {
      return next.handle();
    }

    const response = http.getResponse<Response>();
    const event = {
      userId,
      action: handler.action,
      entityType: handler.entityType,
      ipAddress: request.ip,
    };

    return next.handle().pipe(
      tap({
        next: (result) => {
          const entityId = handler.entityType
            ? (readUuid(result, 'id') ??
              (handler.bodyIdentifier &&
                readUuid(request.body, handler.bodyIdentifier)))
            : undefined;

          void this.auditLogsService.recordAutomatic({
            ...event,
            entityId,
            meta: { outcome: 'success', httpStatus: response.statusCode },
          });
        },
        error: (error: unknown) => {
          const httpStatus =
            error instanceof HttpException
              ? error.getStatus()
              : HttpStatus.INTERNAL_SERVER_ERROR;

          void this.auditLogsService.recordAutomatic({
            ...event,
            meta: { outcome: 'failure', httpStatus },
          });
        },
      }),
    );
  }
}
