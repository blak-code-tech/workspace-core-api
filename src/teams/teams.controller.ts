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
  Query,
} from '@nestjs/common';
import { TeamsService } from './teams.service';
import { CreateTeamDto } from './dto/create-team.dto';
import { CreateTeamMemberDto } from './dto/create-team-member.dto';
import { UpdateTeamMemberRoleDto } from './dto/update-team-member-role.dto';
import { DeleteTeamMemberDto } from './dto/delete-team-member.dto';
import { DeleteTeamDto } from './dto/delete-team.dto';
import { UpdateTeamDto } from './dto/update-team.dto';
import { ApiBearerAuth, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { PaginationQueryDto } from 'src/common/pagination/pagination.dto';
import { ActorId, requireScopeId } from 'src/common/tenant-access';

@ApiBearerAuth()
@Controller('teams')
export class TeamsController {
  constructor(private readonly teamsService: TeamsService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createTeam(@ActorId() actorId: string, @Body() data: CreateTeamDto) {
    return this.teamsService.createTeam(actorId, data);
  }

  @Post('add-member')
  @HttpCode(HttpStatus.CREATED)
  addMember(@ActorId() actorId: string, @Body() data: CreateTeamMemberDto) {
    return this.teamsService.addMember(actorId, data);
  }

  @Patch('update-member-role')
  @HttpCode(HttpStatus.OK)
  updateMemberRole(
    @ActorId() actorId: string,
    @Body() data: UpdateTeamMemberRoleDto,
  ) {
    return this.teamsService.updateTeamMemberRole(actorId, data);
  }

  @Delete('remove-member')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMember(@ActorId() actorId: string, @Body() data: DeleteTeamMemberDto) {
    return this.teamsService.removeTeamMember(actorId, data.teamMemberId);
  }

  @Delete('remove')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeTeam(@ActorId() actorId: string, @Body() data: DeleteTeamDto) {
    return this.teamsService.removeTeam(actorId, data.teamId);
  }

  @Get('user-teams')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get teams for the authenticated user with pagination',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of teams' })
  getTeamsByUserId(
    @ActorId() actorId: string,
    @Query() paginationQuery: PaginationQueryDto,
  ) {
    return this.teamsService.getTeamsByUserId(
      actorId,
      paginationQuery.cursor,
      paginationQuery.limit,
      paginationQuery.direction,
    );
  }

  @Get('members')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get team members with pagination' })
  @ApiResponse({ status: 200, description: 'Paginated list of team members' })
  getTeamMembers(
    @ActorId() actorId: string,
    @Query('teamId') teamId: string,
    @Query() paginationQuery: PaginationQueryDto,
  ) {
    return this.teamsService.getTeamMembers(
      actorId,
      requireScopeId(teamId, 'teamId'),
      paginationQuery.cursor,
      paginationQuery.limit,
      paginationQuery.direction,
    );
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  getTeamById(@ActorId() actorId: string, @Param('id') id: string) {
    return this.teamsService.getTeamById(actorId, id);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  updateTeam(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Body() data: UpdateTeamDto,
  ) {
    return this.teamsService.updateTeam(actorId, id, data);
  }
}
