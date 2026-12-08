import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type ProjectRole, type TeamRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthModule } from '../src/auth/auth.module';
import { DocumentsModule } from '../src/documents/documents.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ProjectsModule } from '../src/projects/projects.module';
import { TeamsModule } from '../src/teams/teams.module';
import type { PaginatedResponse } from '../src/common/pagination/pagination.types';

type Actor = { id: string; token: string };
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

describe('Tenant authorization (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const teamIds: string[] = [];
  const emails: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        AuthModule,
        TeamsModule,
        ProjectsModule,
        DocumentsModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  });

  afterEach(async () => {
    const ids = teamIds.splice(0);
    const fixtureEmails = emails.splice(0);
    const users = await prisma.user.findMany({
      where: { email: { in: fixtureEmails } },
      select: { id: true },
    });
    await prisma?.$transaction([
      prisma.auditLog.deleteMany({
        where: { userId: { in: users.map(({ id }) => id) } },
      }),
      prisma.project.deleteMany({ where: { teamId: { in: ids } } }),
      prisma.team.deleteMany({ where: { id: { in: ids } } }),
      prisma.user.deleteMany({ where: { email: { in: fixtureEmails } } }),
    ]);
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await prisma?.$disconnect();
    }
  });

  async function signUp(firstName: string): Promise<Actor> {
    const email = `tenant-${randomUUID()}@example.test`;
    emails.push(email);
    const response = await request(app.getHttpServer())
      .post('/auth/sign-up')
      .send({
        email,
        firstName,
        lastName: 'Fixture',
        password: 'FixturePass123!',
      })
      .expect(201);
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email } });
    const { access_token: token } = response.body as { access_token: string };
    return { id, token };
  }

  function call(actor: Actor, method: Method, path: string) {
    return request(app.getHttpServer())[method](path).auth(actor.token, {
      type: 'bearer',
    });
  }

  async function createTeam(actor: Actor, name = 'Workspace') {
    const response = await call(actor, 'post', '/teams/create')
      .send({ name })
      .expect(201);
    const { id } = response.body as { id: string };
    teamIds.push(id);
    return id;
  }

  async function createProject(actor: Actor, teamId: string, name = 'Launch') {
    const response = await call(actor, 'post', '/projects/create')
      .send({ teamId, name })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  async function addTeamMember(
    actor: Actor,
    teamId: string,
    target: Actor,
    role: TeamRole = 'MEMBER',
  ) {
    const response = await call(actor, 'post', '/teams/add-member')
      .send({ teamId, userId: target.id, role })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  async function addProjectMember(
    actor: Actor,
    projectId: string,
    target: Actor,
    role: ProjectRole,
  ) {
    const response = await call(actor, 'post', '/projects/add-member')
      .send({ projectId, userId: target.id, role })
      .expect(201);
    return response.body as { id: string; userId: string; addedBy: string };
  }

  async function createDocument(
    actor: Actor,
    projectId: string,
    title = 'Launch brief',
  ) {
    const response = await call(actor, 'post', '/documents/create')
      .send({ projectId, title })
      .expect(201);
    return response.body as { id: string; authorId: string; content: string };
  }

  it('derives team ownership and listing from the authenticated account', async () => {
    const owner = await signUp('Owner');
    const otherOwner = await signUp('Other');
    const teamId = await createTeam(owner);
    const otherTeamId = await createTeam(otherOwner);
    const response = await call(owner, 'get', '/teams/user-teams').expect(200);

    expect(response.body).toMatchObject({ data: [{ id: teamId }] });
    expect(
      await prisma.teamMember.findUnique({
        where: { userId_teamId: { userId: owner.id, teamId } },
      }),
    ).toMatchObject({ role: 'OWNER' });

    await call(owner, 'get', `/teams/${otherTeamId}`).expect(404);
    await call(owner, 'get', '/teams/members')
      .query({ teamId: otherTeamId })
      .expect(404);
    await call(owner, 'patch', `/teams/${otherTeamId}`)
      .send({ name: 'Renamed', description: 'New description' })
      .expect(404);
    await request(app.getHttpServer()).get('/teams/user-teams').expect(401);
  });

  it('uses timestamp and UUID ordering for each scoped workspace list', async () => {
    const owner = await signUp('Owner');
    const member = await signUp('Member');
    const teamId = await createTeam(owner);
    await createTeam(owner, 'Other team');
    await addTeamMember(owner, teamId, member);
    const projectId = await createProject(owner, teamId);
    await createProject(owner, teamId, 'Other project');
    await addProjectMember(owner, projectId, member, 'EDITOR');
    await createDocument(owner, projectId);
    await createDocument(owner, projectId, 'Launch checklist');

    const cases = [
      {
        path: '/teams/user-teams',
        ids: teamIds,
        update: (id: string, createdAt: Date) =>
          prisma.team.update({ where: { id }, data: { createdAt } }),
      },
      {
        path: `/teams/members?teamId=${teamId}`,
        ids: (await prisma.teamMember.findMany({ where: { teamId } })).map(
          ({ id }) => id,
        ),
        update: (id: string, createdAt: Date) =>
          prisma.teamMember.update({ where: { id }, data: { createdAt } }),
      },
      {
        path: `/projects?teamId=${teamId}`,
        ids: (await prisma.project.findMany({ where: { teamId } })).map(
          ({ id }) => id,
        ),
        update: (id: string, createdAt: Date) =>
          prisma.project.update({ where: { id }, data: { createdAt } }),
      },
      {
        path: `/projects/members?projectId=${projectId}`,
        ids: (
          await prisma.projectMember.findMany({ where: { projectId } })
        ).map(({ id }) => id),
        update: (id: string, createdAt: Date) =>
          prisma.projectMember.update({ where: { id }, data: { createdAt } }),
      },
      {
        path: `/documents?projectId=${projectId}`,
        ids: (await prisma.document.findMany({ where: { projectId } })).map(
          ({ id }) => id,
        ),
        update: (id: string, createdAt: Date) =>
          prisma.document.update({ where: { id }, data: { createdAt } }),
      },
    ];

    for (const { path, ids, update } of cases) {
      expect(ids).toHaveLength(2);
      const [newer, older] = [...ids].sort();
      await update(newer, new Date('2026-03-02T12:00:00.000Z'));
      await update(older, new Date('2026-03-01T12:00:00.000Z'));

      const firstResponse = await call(owner, 'get', path)
        .query({ limit: 1 })
        .expect(200);
      const first = firstResponse.body as PaginatedResponse<{ id: string }>;
      expect(first.data.map(({ id }) => id)).toEqual([newer]);
      expect(first.pageInfo).toMatchObject({
        hasNextPage: true,
        hasPreviousPage: false,
      });

      const secondResponse = await call(owner, 'get', path)
        .query({ limit: 1, cursor: first.pageInfo.endCursor })
        .expect(200);
      const second = secondResponse.body as PaginatedResponse<{ id: string }>;
      expect(second.data.map(({ id }) => id)).toEqual([older]);
      expect(second.pageInfo).toMatchObject({
        hasNextPage: false,
        hasPreviousPage: true,
      });

      const backwardResponse = await call(owner, 'get', path)
        .query({
          limit: 1,
          direction: 'backward',
          cursor: second.pageInfo.startCursor,
        })
        .expect(200);
      expect(backwardResponse.body).toEqual(first);
      await call(owner, 'get', path).query({ cursor: 'invalid!!' }).expect(400);
    }
  });

  it('separates tenant roles and persists the acting project administrator', async () => {
    const owner = await signUp('Owner');
    const admin = await signUp('Admin');
    const peer = await signUp('Peer');
    const member = await signUp('Member');
    const teamId = await createTeam(owner);
    await addTeamMember(owner, teamId, admin, 'ADMIN');
    const peerId = await addTeamMember(owner, teamId, peer, 'ADMIN');
    const memberId = await addTeamMember(owner, teamId, member);

    await call(admin, 'delete', '/teams/remove-member')
      .send({ teamMemberId: peerId })
      .expect(403);
    await call(admin, 'patch', '/teams/update-member-role')
      .send({ teamMemberId: memberId, role: 'ADMIN' })
      .expect(403);
    await call(admin, 'delete', '/teams/remove').send({ teamId }).expect(403);
    await call(member, 'post', '/projects/create')
      .send({ teamId, name: 'Member proposal' })
      .expect(403);

    const projectId = await createProject(admin, teamId);
    await call(peer, 'get', `/projects/${projectId}`).expect(404);
    const response = await call(owner, 'get', '/projects/members')
      .query({ projectId })
      .expect(200);
    await call(owner, 'get', '/projects/members')
      .send({ projectId })
      .expect(200);
    const { data } = response.body as {
      data: { userId: string; role: ProjectRole; addedBy: string }[];
    };
    expect(data.find(({ userId }) => userId === owner.id)).toMatchObject({
      role: 'ADMIN',
      addedBy: admin.id,
    });
    expect(data.find(({ userId }) => userId === admin.id)).toMatchObject({
      role: 'ADMIN',
      addedBy: admin.id,
    });

    const membership = await addProjectMember(
      admin,
      projectId,
      member,
      'VIEWER',
    );
    expect(membership).toMatchObject({ userId: member.id, addedBy: admin.id });
    await call(member, 'put', `/projects/${projectId}`)
      .send({ name: 'Viewer update' })
      .expect(403);
    await call(member, 'patch', '/projects/update-member-role')
      .send({ projectMemberId: membership.id, role: 'EDITOR' })
      .expect(403);
  });

  it('scopes projects, target memberships, and names to their tenant', async () => {
    const owner = await signUp('Owner');
    const otherOwner = await signUp('Other');
    const otherMember = await signUp('Other member');
    const teamId = await createTeam(owner);
    const otherTeamId = await createTeam(otherOwner);
    const projectId = await createProject(owner, teamId);
    const otherProjectId = await createProject(otherOwner, otherTeamId);
    const teamTargetId = await addTeamMember(
      otherOwner,
      otherTeamId,
      otherMember,
    );
    const projectTarget = await addProjectMember(
      otherOwner,
      otherProjectId,
      otherMember,
      'EDITOR',
    );

    await call(owner, 'get', '/projects')
      .query({ teamId: otherTeamId })
      .expect(404);
    await call(owner, 'get', '/projects/members')
      .query({ projectId: otherProjectId })
      .expect(404);
    await call(owner, 'delete', '/teams/remove-member')
      .send({ teamMemberId: teamTargetId })
      .expect(404);
    await call(owner, 'patch', '/projects/update-member-role')
      .send({ projectMemberId: projectTarget.id, role: 'VIEWER' })
      .expect(404);
    await call(owner, 'post', '/projects/add-member')
      .send({ projectId, userId: otherMember.id, role: 'VIEWER' })
      .expect(400);
  });

  it('uses project roles for document writes and checks the document project', async () => {
    const owner = await signUp('Owner');
    const viewer = await signUp('Viewer');
    const editor = await signUp('Editor');
    const teamId = await createTeam(owner);
    const projectId = await createProject(owner, teamId);
    const otherProjectId = await createProject(owner, teamId, 'Roadmap');
    await addTeamMember(owner, teamId, viewer);
    await addTeamMember(owner, teamId, editor);
    await addProjectMember(owner, projectId, viewer, 'VIEWER');
    await addProjectMember(owner, projectId, editor, 'EDITOR');

    const document = await createDocument(editor, projectId);
    expect(document).toMatchObject({ authorId: editor.id, content: '' });
    const path = `/documents/${document.id}`;
    await call(viewer, 'get', path).query({ projectId }).expect(200);
    await call(viewer, 'get', path).send({ projectId }).expect(200);
    await call(viewer, 'get', '/documents').query({ projectId }).expect(200);
    await call(viewer, 'get', '/documents').send({ projectId }).expect(200);
    await call(viewer, 'get', '/projects/members')
      .send({ projectId })
      .expect(200);
    await call(owner, 'get', path)
      .query({ projectId: otherProjectId })
      .expect(404);
    await call(owner, 'get', path).expect(400);
    await call(viewer, 'post', '/documents/create')
      .send({ projectId, title: 'Viewer draft' })
      .expect(403);
    await call(viewer, 'patch', path)
      .send({ projectId, title: 'Viewer edit' })
      .expect(403);
    await call(editor, 'patch', path)
      .send({ projectId, title: 'Edited', requestUserId: editor.id })
      .expect(200);
    await call(editor, 'delete', path).send({ projectId }).expect(403);

    await call(owner, 'delete', path).send({ projectId }).expect(204);
    await call(owner, 'get', path).query({ projectId }).expect(404);
  });

  it('revokes project grants when a team member is removed and rejoining does not restore them', async () => {
    const owner = await signUp('Owner');
    const member = await signUp('Member');
    const teamId = await createTeam(owner);
    const otherTeamId = await createTeam(member, 'Independent workspace');
    const projectId = await createProject(owner, teamId);
    const otherProjectId = await createProject(member, otherTeamId);
    const teamMemberId = await addTeamMember(owner, teamId, member);
    await addProjectMember(owner, projectId, member, 'ADMIN');
    const document = await createDocument(owner, projectId);

    await call(member, 'get', `/projects/${projectId}`).expect(200);
    await call(owner, 'delete', '/teams/remove-member')
      .send({ teamMemberId })
      .expect(204);
    await call(member, 'get', `/projects/${projectId}`).expect(404);
    await call(member, 'get', `/documents/${document.id}`)
      .query({ projectId })
      .expect(404);
    await call(member, 'put', `/projects/${projectId}`)
      .send({ name: 'New title' })
      .expect(404);
    await call(member, 'get', `/projects/${otherProjectId}`).expect(200);
    expect(
      await prisma.projectMember.findUnique({
        where: { userId_projectId: { userId: member.id, projectId } },
      }),
    ).toBeNull();

    await addTeamMember(owner, teamId, member);
    await call(member, 'get', `/projects/${projectId}`).expect(404);
    await addProjectMember(owner, projectId, member, 'VIEWER');
    await call(member, 'get', `/projects/${projectId}`).expect(200);
  });

  it('filters legacy project grants whose user lacks an active team membership', async () => {
    const owner = await signUp('Owner');
    const formerMember = await signUp('Former member');
    const teamId = await createTeam(owner);
    const projectId = await createProject(owner, teamId);
    await prisma.projectMember.create({
      data: {
        userId: formerMember.id,
        projectId,
        addedBy: owner.id,
        role: 'ADMIN',
      },
    });
    const response = await call(owner, 'get', `/projects/${projectId}`).expect(
      200,
    );
    expect(response.body).toMatchObject({
      projectMembers: [{ userId: owner.id }],
      _count: { projectMembers: 1 },
    });
    await call(formerMember, 'get', `/projects/${projectId}`).expect(404);

    await addTeamMember(owner, teamId, formerMember);
    await call(formerMember, 'get', `/projects/${projectId}`).expect(404);
  });

  it('keeps a project grant revoked when a team removal and a grant run concurrently', async () => {
    const owner = await signUp('Owner');
    const member = await signUp('Member');
    const teamId = await createTeam(owner);
    const projectId = await createProject(owner, teamId);
    const teamMemberId = await addTeamMember(owner, teamId, member);

    const removeMember = () =>
      call(owner, 'delete', '/teams/remove-member').send({ teamMemberId });
    const [removal, grant] = await Promise.all([
      removeMember(),
      call(owner, 'post', '/projects/add-member').send({
        projectId,
        userId: member.id,
        role: 'VIEWER',
      }),
    ]);

    const retryableConflict = 'Concurrent tenant update. Please retry.';
    expect([201, 400, 409]).toContain(grant.status);
    if (grant.status === 400) {
      expect(grant.body).toMatchObject({
        message: 'User is not an active member of the team',
      });
    }
    if (grant.status === 409) {
      expect(grant.body).toMatchObject({ message: retryableConflict });
    }

    expect([204, 409]).toContain(removal.status);
    if (removal.status === 409) {
      expect(removal.body).toMatchObject({ message: retryableConflict });
      await removeMember().expect(204);
    }
    expect(
      await prisma.projectMember.findUnique({
        where: { userId_projectId: { userId: member.id, projectId } },
      }),
    ).toBeNull();
    await call(member, 'get', `/projects/${projectId}`).expect(404);
  });

  it('denies child access when a project or team is soft-deleted', async () => {
    const owner = await signUp('Owner');
    const teamId = await createTeam(owner);
    const projectId = await createProject(owner, teamId);
    const document = await createDocument(owner, projectId);

    await call(owner, 'delete', '/projects/remove')
      .send({ projectId })
      .expect(204);
    await call(owner, 'get', '/projects/members')
      .query({ projectId })
      .expect(404);
    await call(owner, 'get', `/documents/${document.id}`)
      .query({ projectId })
      .expect(404);
    await call(owner, 'patch', `/documents/${document.id}`)
      .send({ projectId, title: 'Closed project' })
      .expect(404);

    const secondProject = await createProject(owner, teamId, 'Second project');
    const secondDocument = await createDocument(owner, secondProject);
    await call(owner, 'delete', '/teams/remove').send({ teamId }).expect(204);
    await call(owner, 'get', '/teams/members').query({ teamId }).expect(404);
    await call(owner, 'get', `/projects/${secondProject}`).expect(404);
    await call(owner, 'get', `/documents/${secondDocument.id}`)
      .query({ projectId: secondProject })
      .expect(404);
  });
});
