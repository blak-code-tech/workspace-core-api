import {
  BadRequestException,
  ConflictException,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, ProjectRole, TeamRole } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';

export const ActorId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: { sub?: unknown } }>();

    if (typeof user?.sub !== 'string' || user.sub.trim().length === 0) {
      throw new UnauthorizedException();
    }

    return user.sub;
  },
);

export function requireScopeId(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BadRequestException(`${name} is required`);
  }

  return value;
}

export function activeTeamFor(userId: string): Prisma.TeamWhereInput {
  return {
    deletedAt: null,
    members: { some: { userId, user: { deletedAt: null } } },
  };
}

export function activeProjectFor(userId: string): Prisma.ProjectWhereInput {
  return {
    deletedAt: null,
    team: activeTeamFor(userId),
    projectMembers: { some: { userId } },
  };
}

export function activeProjectMemberInTeam(
  teamId: string,
): Prisma.ProjectMemberWhereInput {
  return { user: { deletedAt: null, teamMembers: { some: { teamId } } } };
}

export async function requireTeamAccess(
  db: Prisma.TransactionClient,
  teamId: string,
  actorId: string,
  roles?: readonly TeamRole[],
): Promise<TeamRole> {
  const member = await db.teamMember.findFirst({
    where: {
      teamId,
      userId: actorId,
      team: { deletedAt: null },
      user: { deletedAt: null },
    },
    select: { role: true },
  });

  if (!member) {
    throw new NotFoundException('Team not found');
  }
  if (roles && !roles.includes(member.role)) {
    throw new ForbiddenException('Insufficient team permissions');
  }

  return member.role;
}

export async function requireProjectAccess(
  db: Prisma.TransactionClient,
  projectId: string,
  actorId: string,
  roles?: readonly ProjectRole[],
) {
  const project = await db.project.findFirst({
    where: { id: projectId, ...activeProjectFor(actorId) },
    select: {
      teamId: true,
      projectMembers: { where: { userId: actorId }, select: { role: true } },
    },
  });

  const role = project?.projectMembers[0]?.role;
  if (!project || !role) {
    throw new NotFoundException('Project not found');
  }
  if (roles && !roles.includes(role)) {
    throw new ForbiddenException('Insufficient project permissions');
  }

  return { teamId: project.teamId };
}

// A tenant mutation must authorize and write against the same serializable state.
export async function withTenantWrite<T>(
  prisma: PrismaService,
  write: (db: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(write, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2034'
      ) {
        throw error;
      }
      if (attempt === 3) {
        throw new ConflictException('Concurrent tenant update. Please retry.');
      }
    }
  }
}
