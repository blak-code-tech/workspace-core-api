import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProjectRole, TeamRole } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateProjectMemberDto } from './dto/create-project-member.dto';
import { UpdateProjectMemberRoleDto } from './dto/update-project-member-role.dto';
import safeUserSelect from 'src/users/validators/safe-select.validator';
import { paginate } from 'src/common/pagination/pagination.helper';
import {
  activeProjectFor,
  activeProjectMemberInTeam,
  requireProjectAccess,
  requireTeamAccess,
  withTenantWrite,
} from 'src/common/tenant-access';

const PROJECT_ADMINS = [ProjectRole.ADMIN];

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  createProject(actorId: string, data: CreateProjectDto) {
    return withTenantWrite(this.prisma, async (db) => {
      await requireTeamAccess(db, data.teamId, actorId, [
        TeamRole.ADMIN,
        TeamRole.OWNER,
      ]);

      const existingProject = await db.project.findFirst({
        where: { name: data.name, teamId: data.teamId, deletedAt: null },
        select: { id: true },
      });
      if (existingProject) {
        throw new BadRequestException('Project already exists');
      }

      const teamOwner = await db.teamMember.findFirst({
        where: {
          teamId: data.teamId,
          role: TeamRole.OWNER,
          user: { deletedAt: null },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { userId: true },
      });
      if (!teamOwner) {
        throw new ConflictException(
          'A team owner is required to create a project',
        );
      }
      const initialAdmins = new Set([actorId, teamOwner.userId]);

      return db.project.create({
        data: {
          name: data.name,
          teamId: data.teamId,
          description: data.description,
          projectMembers: {
            createMany: {
              data: Array.from(initialAdmins, (userId) => ({
                userId,
                role: ProjectRole.ADMIN,
                addedBy: actorId,
              })),
            },
          },
        },
      });
    });
  }

  async getProjectById(actorId: string, id: string) {
    const { teamId } = await requireProjectAccess(this.prisma, id, actorId);
    const activeMembers = activeProjectMemberInTeam(teamId);
    const project = await this.prisma.project.findFirst({
      where: { id, ...activeProjectFor(actorId) },
      include: {
        projectMembers: {
          where: activeMembers,
          include: { user: { select: safeUserSelect } },
        },
        _count: { select: { projectMembers: { where: activeMembers } } },
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    return project;
  }

  async getProjectMembers(
    actorId: string,
    projectId: string,
    cursor?: string,
    limit?: number,
    direction?: 'forward' | 'backward',
  ) {
    const { teamId } = await requireProjectAccess(
      this.prisma,
      projectId,
      actorId,
    );

    const where: Prisma.ProjectMemberWhereInput = {
      projectId,
      project: activeProjectFor(actorId),
      ...activeProjectMemberInTeam(teamId),
    };
    return paginate(
      ({ filter, orderBy, take }) =>
        this.prisma.projectMember.findMany({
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

  async getProjectsByTeamId(
    actorId: string,
    teamId: string,
    cursor?: string,
    limit?: number,
    direction?: 'forward' | 'backward',
  ) {
    await requireTeamAccess(this.prisma, teamId, actorId);

    const where: Prisma.ProjectWhereInput = {
      teamId,
      ...activeProjectFor(actorId),
    };
    return paginate(
      ({ filter, orderBy, take }) =>
        this.prisma.project.findMany({
          where: { AND: [where, filter] },
          include: {
            _count: {
              select: {
                projectMembers: { where: activeProjectMemberInTeam(teamId) },
              },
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

  updateProject(actorId: string, id: string, data: UpdateProjectDto) {
    return withTenantWrite(this.prisma, async (db) => {
      await requireProjectAccess(db, id, actorId, PROJECT_ADMINS);

      return db.project.update({
        where: { id },
        data: { name: data.name, description: data.description },
      });
    });
  }

  addMemberToProject(actorId: string, data: CreateProjectMemberDto) {
    return withTenantWrite(this.prisma, async (db) => {
      const { teamId } = await requireProjectAccess(
        db,
        data.projectId,
        actorId,
        PROJECT_ADMINS,
      );
      const target = await db.teamMember.findFirst({
        where: { teamId, userId: data.userId, user: { deletedAt: null } },
        select: { id: true },
      });
      if (!target) {
        throw new BadRequestException(
          'User is not an active member of the team',
        );
      }

      const existingMember = await db.projectMember.findUnique({
        where: {
          userId_projectId: { userId: data.userId, projectId: data.projectId },
        },
        select: { id: true },
      });
      if (existingMember) {
        throw new BadRequestException(
          'User is already a member of the project',
        );
      }

      return db.projectMember.create({
        data: {
          projectId: data.projectId,
          userId: data.userId,
          role: data.role,
          addedBy: actorId,
        },
      });
    });
  }

  removeMemberFromProject(actorId: string, projectMemberId: string) {
    return withTenantWrite(this.prisma, async (db) => {
      await this.requireProjectMemberManagement(db, actorId, projectMemberId);
      return db.projectMember.delete({ where: { id: projectMemberId } });
    });
  }

  updateMemberRole(actorId: string, data: UpdateProjectMemberRoleDto) {
    return withTenantWrite(this.prisma, async (db) => {
      await this.requireProjectMemberManagement(
        db,
        actorId,
        data.projectMemberId,
      );
      return db.projectMember.update({
        where: { id: data.projectMemberId },
        data: { role: data.role },
      });
    });
  }

  deleteProject(actorId: string, id: string) {
    return withTenantWrite(this.prisma, async (db) => {
      await requireProjectAccess(db, id, actorId, PROJECT_ADMINS);
      return db.project.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
    });
  }

  private async requireProjectMemberManagement(
    db: Prisma.TransactionClient,
    actorId: string,
    projectMemberId: string,
  ) {
    const target = await db.projectMember.findFirst({
      where: { id: projectMemberId, project: activeProjectFor(actorId) },
      select: { projectId: true },
    });
    if (!target) {
      throw new NotFoundException('Project member not found');
    }

    await requireProjectAccess(db, target.projectId, actorId, PROJECT_ADMINS);
  }
}
