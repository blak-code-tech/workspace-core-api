import {
  type INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PlatformRole, ProjectRole, TeamRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AuditAction } from '../src/audit-logs/enums/audit-action.enum';
import type { PaginatedResponse } from '../src/common/pagination/pagination.types';
import { PrismaService } from '../src/prisma/prisma.service';

type AuditPage = PaginatedResponse<{
  id: string;
  userId: string;
  action: AuditAction;
}>;

describe('Audit logs (e2e)', () => {
  const suffix = randomUUID();
  const adminEmail = `audit-admin-${suffix}@example.test`;
  const userEmail = `audit-user-${suffix}@example.test`;
  const password = `TestA1!${suffix}`;
  const teamIds: string[] = [];
  let app: INestApplication<Server>;
  let prisma: PrismaService;
  let adminId: string;
  let userId: string;
  let adminToken: string;
  let userToken: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    app.enableVersioning({ type: VersioningType.URI });
    await app.init();
    prisma = app.get(PrismaService);

    for (const email of [adminEmail, userEmail]) {
      await request(app.getHttpServer())
        .post('/auth/sign-up')
        .send({ email, password, firstName: 'Audit', lastName: 'Test' })
        .expect(201);
    }

    const admin = await prisma.user.update({
      where: { email: adminEmail },
      data: { role: PlatformRole.ADMIN },
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: userEmail },
    });
    adminId = admin.id;
    userId = user.id;
    adminToken = (await signIn(adminEmail)).access_token;
    userToken = (await signIn(userEmail)).access_token;

    await prisma.auditLog.create({
      data: {
        userId,
        action: AuditAction.UPDATE_USER,
        entityType: 'User',
        entityId: userId,
      },
    });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        if (teamIds.length) {
          await prisma.document.deleteMany({
            where: { project: { teamId: { in: teamIds } } },
          });
          await prisma.project.deleteMany({
            where: { teamId: { in: teamIds } },
          });
          await prisma.team.deleteMany({ where: { id: { in: teamIds } } });
        }
        const users = await prisma.user.findMany({
          where: { email: { in: [adminEmail, userEmail] } },
          select: { id: true },
        });
        await prisma.auditLog.deleteMany({
          where: { userId: { in: users.map(({ id }) => id) } },
        });
        await prisma.user.deleteMany({
          where: { email: { in: [adminEmail, userEmail] } },
        });
      }
    } finally {
      await app?.close();
    }
  });

  async function signIn(email: string) {
    const response = await request(app.getHttpServer())
      .post('/auth/sign-in')
      .send({ email, password })
      .expect(200);
    return response.body as { access_token: string; refresh_token: string };
  }

  async function waitForAudit(
    action: AuditAction,
    entityId?: string,
    httpStatus?: number,
  ) {
    const deadline = Date.now() + 2_000;
    do {
      const event = await prisma.auditLog.findFirst({
        where: {
          userId,
          action,
          entityId,
          ...(httpStatus === undefined
            ? {}
            : { meta: { path: ['httpStatus'], equals: httpStatus } }),
        },
      });
      if (event) return event;
      await delay(20);
    } while (Date.now() < deadline);
    throw new Error(`Timed out waiting for ${action} audit event`);
  }

  it.each([
    ['/health', 'database'],
    ['/health/ready', 'database'],
    ['/health/live', 'process'],
  ])('exposes %s without authentication', async (path, indicator) => {
    const response = await request(app.getHttpServer())
      .get(path)
      .expect('Cache-Control', /no-store/)
      .expect(200);
    expect(response.body).toEqual({
      status: 'ok',
      info: { [indicator]: { status: 'up' } },
      error: {},
      details: { [indicator]: { status: 'up' } },
    });
  });

  it('logs team creation and removal with minimal metadata and the target ID', async () => {
    const response = await request(app.getHttpServer())
      .post('/teams/create?trace=private-query')
      .set('Authorization', `Bearer ${userToken}`)
      .set('User-Agent', 'private-user-agent')
      .send({
        name: `Audit ${suffix}`,
        description: 'private team description',
      })
      .expect(201);
    const team = response.body as { id: string };
    teamIds.push(team.id);

    const creation = await waitForAudit(AuditAction.CREATE_TEAM, team.id);
    expect(creation).toMatchObject({
      userId,
      entityType: 'Team',
      entityId: team.id,
    });
    expect(creation.meta).toEqual({ outcome: 'success', httpStatus: 201 });

    await request(app.getHttpServer())
      .delete('/teams/remove')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ teamId: team.id })
      .expect(204);

    const removal = await waitForAudit(AuditAction.DELETE_TEAM, team.id);
    expect(removal.entityType).toBe('Team');
    expect(removal.meta).toEqual({ outcome: 'success', httpStatus: 204 });
  });

  it('uses the actual project update, member removal, and document read handlers', async () => {
    const team = await prisma.team.create({
      data: {
        name: `Audit project team ${suffix}`,
        members: {
          create: [{ userId, role: TeamRole.OWNER }, { userId: adminId }],
        },
      },
    });
    teamIds.push(team.id);
    const project = await prisma.project.create({
      data: {
        name: 'Project',
        teamId: team.id,
        projectMembers: {
          create: [
            { userId, addedBy: userId, role: ProjectRole.ADMIN },
            { userId: adminId, addedBy: userId, role: ProjectRole.VIEWER },
          ],
        },
      },
      include: { projectMembers: true },
    });
    const member = project.projectMembers.find(
      (member) => member.userId === adminId,
    )!;
    const document = await prisma.document.create({
      data: {
        authorId: userId,
        projectId: project.id,
        title: 'Document',
        content: 'private document text',
      },
    });

    await request(app.getHttpServer())
      .put(`/projects/${project.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ name: 'Updated project' })
      .expect(200);
    const update = await waitForAudit(AuditAction.UPDATE_PROJECT, project.id);
    expect(update.entityType).toBe('Project');
    expect(update.meta).toEqual({ outcome: 'success', httpStatus: 200 });

    await request(app.getHttpServer())
      .delete('/projects/remove-member')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ projectMemberId: member.id })
      .expect(204);
    const removal = await waitForAudit(
      AuditAction.REMOVE_PROJECT_MEMBER,
      member.id,
    );
    expect(removal.entityType).toBe('ProjectMember');
    expect(removal.meta).toEqual({ outcome: 'success', httpStatus: 204 });

    await request(app.getHttpServer())
      .get(`/documents/${document.id}?projectId=${project.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    const read = await waitForAudit(AuditAction.VIEW_DOCUMENT, document.id);
    expect(read.entityType).toBe('Document');
    expect(read.meta).toEqual({ outcome: 'success', httpStatus: 200 });
  });

  it('logs validation failures without copying request fields or error text', async () => {
    await request(app.getHttpServer())
      .post('/teams/create?trace=private-query')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ name: 'x', description: 'private team description' })
      .expect(400);

    const failure = await waitForAudit(AuditAction.CREATE_TEAM, undefined, 400);
    expect(failure.entityId).toBeNull();
    expect(failure.meta).toEqual({ outcome: 'failure', httpStatus: 400 });
  });

  it('attributes logout to the authenticated actor without retaining credentials', async () => {
    const session = await signIn(userEmail);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${session.access_token}`)
      .send({ refreshToken: session.refresh_token })
      .expect(200);

    const event = await waitForAudit(AuditAction.SIGN_OUT);
    expect(event.entityId).toBeNull();
    expect(event.meta).toEqual({ outcome: 'success', httpStatus: 200 });
  });

  it('audits verified public auth successes with only outcome and status metadata', async () => {
    const session = await signIn(userEmail);
    const attempts = () =>
      prisma.auditLog.count({
        where: { userId, action: AuditAction.REFRESH_TOKEN },
      });
    const prior = await attempts();
    await request(app.getHttpServer())
      .post('/auth/refresh-token')
      .set('User-Agent', 'private-user-agent')
      .send({ refreshToken: session.refresh_token })
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/refresh-token')
      .send({ refreshToken: session.refresh_token })
      .expect(401);
    expect(await attempts()).toBe(prior + 1);

    for (const [action, httpStatus] of [
      [AuditAction.SIGN_UP, 201],
      [AuditAction.SIGN_IN, 200],
      [AuditAction.REFRESH_TOKEN, 200],
    ] as const) {
      const event = await waitForAudit(action, undefined, httpStatus);
      expect(event).toMatchObject({
        userId,
        entityId: null,
        entityType: null,
        meta: { outcome: 'success', httpStatus },
      });
      expect(event.meta).toStrictEqual({ outcome: 'success', httpStatus });
    }
  });

  it('lets an admin filter the list and returns cursor pagination', async () => {
    const response = await request(app.getHttpServer())
      .get(`/audit-logs?userId=${userId}&action=UPDATE_USER&limit=1`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const body = response.body as AuditPage;
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      userId,
      action: AuditAction.UPDATE_USER,
    });
    expect(body.pageInfo.hasNextPage).toBe(false);
    expect(typeof body.pageInfo.endCursor).toBe('string');
  });

  it('pages across UUID ties and timestamp bands and accepts scoped legacy cursors', async () => {
    const ids = Array.from({ length: 3 }, () => randomUUID()).sort();
    const entityType = `Pagination-${suffix}`;
    await prisma.auditLog.createMany({
      data: ids.map((id, index) => ({
        id,
        userId,
        entityType,
        action: AuditAction.DELETE_USER,
        createdAt: new Date(
          index === 0 ? '2026-02-02T12:00:00.000Z' : '2026-02-01T12:00:00.000Z',
        ),
      })),
    });

    const call = (query: Record<string, string | number> = {}) =>
      request(app.getHttpServer())
        .get(`/audit-logs/user/${userId}`)
        .auth(userToken, { type: 'bearer' })
        .query({ entityType, limit: 1, ...query });
    async function page(query: Record<string, string | number> = {}) {
      const response = await call(query).expect(200);
      return response.body as AuditPage;
    }

    const first = await page();
    const second = await page({ cursor: first.pageInfo.endCursor ?? '' });
    const third = await page({ cursor: second.pageInfo.endCursor ?? '' });
    expect(
      [first, second, third].flatMap(({ data }) => data.map(({ id }) => id)),
    ).toEqual([ids[0], ids[2], ids[1]]);
    expect(second.pageInfo).toMatchObject({
      hasNextPage: true,
      hasPreviousPage: true,
    });
    expect(third.pageInfo).toMatchObject({
      hasNextPage: false,
      hasPreviousPage: true,
    });
    expect(
      await page({
        direction: 'backward',
        cursor: second.pageInfo.startCursor ?? '',
      }),
    ).toEqual(first);

    const legacy = Buffer.from(ids[0]).toString('base64');
    expect(await page({ cursor: legacy })).toEqual(second);
    await call({ cursor: legacy, entityType: 'User' }).expect(400);
    await call({ cursor: 'malformed!!' }).expect(400);
    await call({ cursor: '' }).expect(400);
    await call({ direction: 'sideways' }).expect(400);
    await call({ limit: 101 }).expect(400);

    await prisma.auditLog.delete({ where: { id: ids[0] } });
    const afterDeletion = await page({
      cursor: first.pageInfo.endCursor ?? '',
    });
    expect(afterDeletion.data).toEqual(second.data);
    expect(afterDeletion.pageInfo.hasPreviousPage).toBe(false);
    await call({ cursor: legacy }).expect(400);
  });

  it.each(['/audit-logs', '/audit-logs/stats'])(
    'restricts %s to admins',
    async (path) => {
      await request(app.getHttpServer()).get(path).expect(401);
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${userToken}`)
        .expect(403);
    },
  );

  it('lets users see their own audit events and admins see other users’ events', async () => {
    for (const token of [userToken, adminToken]) {
      const response = await request(app.getHttpServer())
        .get(`/audit-logs/user/${userId}?userId=${adminId}&action=UPDATE_USER`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const body = response.body as AuditPage;
      expect(body.data).toHaveLength(1);
      expect(body.data[0].userId).toBe(userId);
    }

    await request(app.getHttpServer())
      .get(`/audit-logs/user/${adminId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
  });

  it('lets an admin retrieve audit stats', async () => {
    const response = await request(app.getHttpServer())
      .get(`/audit-logs/stats?userId=${userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const body = response.body as {
      total: number;
      actionStats: Record<string, number>;
    };
    expect(body.total).toBeGreaterThan(0);
    expect(body.actionStats.UPDATE_USER).toBe(1);
  });

  it('keeps manual entry restricted to admins', async () => {
    const entry = {
      userId: adminId,
      action: AuditAction.UPDATE_USER,
      entityType: 'User',
      entityId: adminId,
      meta: { source: 'fixture' },
    };
    await request(app.getHttpServer())
      .post('/audit-logs')
      .set('Authorization', `Bearer ${userToken}`)
      .send(entry)
      .expect(403);

    const response = await request(app.getHttpServer())
      .post('/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(entry)
      .expect(201);
    expect(response.body).toMatchObject(entry);
  });
});
