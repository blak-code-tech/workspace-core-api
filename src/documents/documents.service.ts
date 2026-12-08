import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProjectRole } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';
import safeUserSelect from 'src/users/validators/safe-select.validator';
import { paginate } from 'src/common/pagination/pagination.helper';
import {
  activeProjectFor,
  requireProjectAccess,
  withTenantWrite,
} from 'src/common/tenant-access';

const DOCUMENT_EDITORS = [ProjectRole.ADMIN, ProjectRole.EDITOR];

@Injectable()
export class DocumentsService {
  constructor(private readonly prisma: PrismaService) {}

  createDocument(actorId: string, data: CreateDocumentDto) {
    return withTenantWrite(this.prisma, async (db) => {
      await requireProjectAccess(db, data.projectId, actorId, DOCUMENT_EDITORS);

      const existingDocument = await db.document.findFirst({
        where: {
          title: data.title,
          projectId: data.projectId,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (existingDocument) {
        throw new BadRequestException(
          'Document with the same title already exists',
        );
      }

      return db.document.create({
        data: {
          title: data.title,
          content: data.content ?? '',
          projectId: data.projectId,
          authorId: actorId,
        },
      });
    });
  }

  async getDocumentById(actorId: string, id: string, projectId: string) {
    const document = await this.prisma.document.findFirst({
      where: {
        id,
        projectId,
        deletedAt: null,
        project: activeProjectFor(actorId),
      },
    });
    if (!document) {
      throw new NotFoundException('Document not found');
    }

    return document;
  }

  async getDocumentsByProjectId(
    actorId: string,
    projectId: string,
    cursor?: string,
    limit?: number,
    direction?: 'forward' | 'backward',
  ) {
    await requireProjectAccess(this.prisma, projectId, actorId);

    const where: Prisma.DocumentWhereInput = {
      projectId,
      deletedAt: null,
      project: activeProjectFor(actorId),
    };
    return paginate(
      ({ filter, orderBy, take }) =>
        this.prisma.document.findMany({
          where: { AND: [where, filter] },
          include: { author: { select: safeUserSelect } },
          orderBy,
          take,
        }),
      cursor,
      limit,
      direction,
    );
  }

  updateDocument(actorId: string, id: string, data: UpdateDocumentDto) {
    return withTenantWrite(this.prisma, async (db) => {
      await this.requireDocumentAccess(
        db,
        actorId,
        id,
        data.projectId,
        DOCUMENT_EDITORS,
      );
      return db.document.update({
        where: { id },
        data: { title: data.title, content: data.content ?? undefined },
      });
    });
  }

  deleteDocument(actorId: string, id: string, projectId: string) {
    return withTenantWrite(this.prisma, async (db) => {
      await this.requireDocumentAccess(db, actorId, id, projectId, [
        ProjectRole.ADMIN,
      ]);
      return db.document.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
    });
  }

  private async requireDocumentAccess(
    db: Prisma.TransactionClient,
    actorId: string,
    id: string,
    projectId: string,
    roles: readonly ProjectRole[],
  ) {
    const document = await db.document.findFirst({
      where: {
        id,
        projectId,
        deletedAt: null,
        project: activeProjectFor(actorId),
      },
      select: { id: true },
    });
    if (!document) {
      throw new NotFoundException('Document not found');
    }

    await requireProjectAccess(db, projectId, actorId, roles);
  }
}
