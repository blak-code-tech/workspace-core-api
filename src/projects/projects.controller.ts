import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateProjectMemberDto } from './dto/create-project-member.dto';
import { UpdateProjectMemberRoleDto } from './dto/update-project-member-role.dto';
import { DeleteProjectDto } from './dto/delete-project.dto';
import { DeleteProjectMemberDto } from './dto/delete-project-member.dto';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { PaginationQueryDto } from 'src/common/pagination/pagination.dto';
import { ActorId, requireScopeId } from 'src/common/tenant-access';

@ApiBearerAuth()
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createProject(@ActorId() actorId: string, @Body() data: CreateProjectDto) {
    return this.projectsService.createProject(actorId, data);
  }

  @Get('members')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get project members with pagination' })
  @ApiQuery({ name: 'projectId', type: String })
  @ApiResponse({
    status: 200,
    description: 'Paginated list of project members',
  })
  getProjectMembers(
    @ActorId() actorId: string,
    @Query('projectId') projectId: string | undefined,
    @Body('projectId') legacyProjectId: string | undefined,
    @Query() paginationQuery: PaginationQueryDto,
  ) {
    return this.projectsService.getProjectMembers(
      actorId,
      requireScopeId(projectId ?? legacyProjectId, 'projectId'),
      paginationQuery.cursor,
      paginationQuery.limit,
      paginationQuery.direction,
    );
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get projects by team ID with pagination' })
  @ApiResponse({ status: 200, description: 'Paginated list of projects' })
  getProjectsByTeamId(
    @ActorId() actorId: string,
    @Query('teamId') teamId: string,
    @Query() paginationQuery: PaginationQueryDto,
  ) {
    return this.projectsService.getProjectsByTeamId(
      actorId,
      requireScopeId(teamId, 'teamId'),
      paginationQuery.cursor,
      paginationQuery.limit,
      paginationQuery.direction,
    );
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  getProjectById(@ActorId() actorId: string, @Param('id') id: string) {
    return this.projectsService.getProjectById(actorId, id);
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  updateProject(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Body() data: UpdateProjectDto,
  ) {
    return this.projectsService.updateProject(actorId, id, data);
  }

  @Delete('remove')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteProject(@ActorId() actorId: string, @Body() data: DeleteProjectDto) {
    return this.projectsService.deleteProject(actorId, data.projectId);
  }

  @Post('add-member')
  @HttpCode(HttpStatus.CREATED)
  addMemberToProject(
    @ActorId() actorId: string,
    @Body() data: CreateProjectMemberDto,
  ) {
    return this.projectsService.addMemberToProject(actorId, data);
  }

  @Delete('remove-member')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMemberFromProject(
    @ActorId() actorId: string,
    @Body() data: DeleteProjectMemberDto,
  ) {
    return this.projectsService.removeMemberFromProject(
      actorId,
      data.projectMemberId,
    );
  }

  @Patch('update-member-role')
  @HttpCode(HttpStatus.OK)
  updateMemberRole(
    @ActorId() actorId: string,
    @Body() data: UpdateProjectMemberRoleDto,
  ) {
    return this.projectsService.updateMemberRole(actorId, data);
  }
}
