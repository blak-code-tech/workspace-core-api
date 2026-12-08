import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TeamRole } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateTeamDto } from './dto/create-team.dto';
import { CreateTeamMemberDto } from './dto/create-team-member.dto';
import { UpdateTeamDto } from './dto/update-team.dto';
import { UpdateTeamMemberRoleDto } from './dto/update-team-member-role.dto';
import safeUserSelect from 'src/users/validators/safe-select.validator';
import { paginate } from 'src/common/pagination/pagination.helper';
import {
  activeTeamFor,
  requireTeamAccess,
  withTenantWrite,
} from 'src/common/tenant-access';

const TEAM_MANAGERS = [TeamRole.OWNER, TeamRole.ADMIN];

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  createTeam(actorId: string, data: CreateTeamDto) {
    return withTenantWrite(this.prisma, async (db) => {
      const actor = await db.user.findUnique({
        where: { id: actorId, deletedAt: null },
        select: { id: true },
      });
      if (!actor) {
        throw new ForbiddenException('An active account is required');
      }

      const existingTeam = await db.team.findFirst({
        where: { name: data.name, ...activeTeamFor(actorId) },
        select: { id: true },
      });
      if (existingTeam) {
        throw new BadRequestException('Team name already exists.');
      }

      return db.team.create({
        data: {
          name: data.name,
          description: data.description,
          members: { create: { userId: actorId, role: TeamRole.OWNER } },
        },
      });
    });
  }

  updateTeam(actorId: string, id: string, data: UpdateTeamDto) {
    return withTenantWrite(this.prisma, async (db) => {
      await requireTeamAccess(db, id, actorId, TEAM_MANAGERS);

      const team = await db.team.findUniqueOrThrow({
        where: { id },
        select: { name: true },
      });
      if (data.name === team.name) {
        throw new BadRequestException('Team name already exists.');
      }

      return db.team.update({
        where: { id },
        data: { name: data.name, description: data.description },
      });
    });
  }

  async getTeamById(actorId: string, id: string) {
    const team = await this.prisma.team.findFirst({
      where: { id, ...activeTeamFor(actorId) },
      include: {
        members: {
          where: { user: { deletedAt: null } },
          include: { user: { select: safeUserSelect } },
        },
      },
    });
    if (!team) {
      throw new NotFoundException('Team not found');
    }

    return team;
  }

  async getTeamsByUserId(
    actorId: string,
    cursor?: string,
    limit?: number,
    direction?: 'forward' | 'backward',
  ) {
    const where: Prisma.TeamWhereInput = {
      ...activeTeamFor(actorId),
    };
    return paginate(
      ({ filter, orderBy, take }) =>
        this.prisma.team.findMany({
          where: { AND: [where, filter] },
          include: {
            _count: {
              select: { members: { where: { user: { deletedAt: null } } } },
            },
          },
          orderBy,
          take,
        }),
      cursor,
      limit,
      direction,
    );
  }

  async getTeamMembers(
    actorId: string,
    teamId: string,
    cursor?: string,
    limit?: number,
    direction?: 'forward' | 'backward',
  ) {
    await requireTeamAccess(this.prisma, teamId, actorId);

    const where: Prisma.TeamMemberWhereInput = {
      teamId,
      team: activeTeamFor(actorId),
      user: { deletedAt: null },
    };
    return paginate(
      ({ filter, orderBy, take }) =>
        this.prisma.teamMember.findMany({
          where: { AND: [where, filter] },
          include: { user: { select: safeUserSelect } },
          orderBy,
          take,
        }),
      cursor,
      limit,
      direction,
    );
  }

  updateTeamMemberRole(actorId: string, data: UpdateTeamMemberRoleDto) {
    return withTenantWrite(this.prisma, async (db) => {
      const actorRole = await this.requireTeamMemberManagement(
        db,
        actorId,
        data.teamMemberId,
      );
      this.requireAssignableRole(actorRole, data.role);

      return db.teamMember.update({
        where: { id: data.teamMemberId },
        data: { role: data.role },
      });
    });
  }

  removeTeamMember(actorId: string, teamMemberId: string) {
    return withTenantWrite(this.prisma, async (db) => {
      await this.requireTeamMemberManagement(db, actorId, teamMemberId);
      const target = await db.teamMember.delete({
        where: { id: teamMemberId },
      });

      await db.projectMember.deleteMany({
        where: { userId: target.userId, project: { teamId: target.teamId } },
      });

      return target;
    });
  }

  removeTeam(actorId: string, teamId: string) {
    return withTenantWrite(this.prisma, async (db) => {
      await requireTeamAccess(db, teamId, actorId, [TeamRole.OWNER]);

      const deletedAt = new Date();
      await db.team.update({ where: { id: teamId }, data: { deletedAt } });
      await db.project.updateMany({
        where: { teamId, deletedAt: null },
        data: { deletedAt },
      });
      await db.document.updateMany({
        where: { project: { teamId }, deletedAt: null },
        data: { deletedAt },
      });
    });
  }

  addMember(actorId: string, data: CreateTeamMemberDto) {
    return withTenantWrite(this.prisma, async (db) => {
      const actorRole = await requireTeamAccess(
        db,
        data.teamId,
        actorId,
        TEAM_MANAGERS,
      );
      if (data.role === TeamRole.OWNER) {
        throw new BadRequestException(
          'Cannot assign OWNER role when adding a member',
        );
      }
      this.requireAssignableRole(actorRole, data.role);

      const target = await db.user.findUnique({
        where: { id: data.userId, deletedAt: null },
        select: { id: true },
      });
      if (!target) {
        throw new NotFoundException('User not found');
      }

      const existingMember = await db.teamMember.findUnique({
        where: { userId_teamId: { userId: data.userId, teamId: data.teamId } },
        select: { id: true },
      });
      if (existingMember) {
        throw new BadRequestException('User is already a member of the team');
      }

      // A new team grant must never restore project grants left by older removals.
      await db.projectMember.deleteMany({
        where: { userId: data.userId, project: { teamId: data.teamId } },
      });

      return db.teamMember.create({
        data: { userId: data.userId, teamId: data.teamId, role: data.role },
      });
    });
  }

  private async requireTeamMemberManagement(
    db: Prisma.TransactionClient,
    actorId: string,
    teamMemberId: string,
  ) {
    const target = await db.teamMember.findFirst({
      where: { id: teamMemberId, team: activeTeamFor(actorId) },
      select: { teamId: true, userId: true, role: true },
    });
    if (!target) {
      throw new NotFoundException('Team member not found');
    }

    const actorRole = await requireTeamAccess(
      db,
      target.teamId,
      actorId,
      TEAM_MANAGERS,
    );
    if (target.userId === actorId) {
      throw new ForbiddenException(
        'You cannot change your own team membership',
      );
    }
    if (target.role === TeamRole.OWNER) {
      throw new ForbiddenException(
        "You cannot change a team owner's membership",
      );
    }
    if (target.role === TeamRole.ADMIN && actorRole !== TeamRole.OWNER) {
      throw new ForbiddenException(
        'Only a team owner can manage another team admin',
      );
    }

    return actorRole;
  }

  private requireAssignableRole(actorRole: TeamRole, requestedRole: TeamRole) {
    if (requestedRole !== TeamRole.MEMBER && actorRole !== TeamRole.OWNER) {
      throw new ForbiddenException(
        'Only a team owner can assign elevated team roles',
      );
    }
  }
}
