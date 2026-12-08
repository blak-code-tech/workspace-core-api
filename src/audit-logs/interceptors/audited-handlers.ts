/* eslint-disable @typescript-eslint/unbound-method -- The registry uses handler references as keys without calling them. */
import { AuthController } from '../../auth/auth.controller';
import { DocumentsController } from '../../documents/documents.controller';
import { ProjectsController } from '../../projects/projects.controller';
import { TeamsController } from '../../teams/teams.controller';
import { AuditAction } from '../enums/audit-action.enum';

export interface AuditedHandler {
  action: AuditAction;
  entityType?: 'Team' | 'TeamMember' | 'Project' | 'ProjectMember' | 'Document';
  // Team removal returns no entity. Its validated DTO supplies the target UUID.
  bodyIdentifier?: 'teamId';
}

const auth = AuthController.prototype;
const teams = TeamsController.prototype;
const projects = ProjectsController.prototype;
const documents = DocumentsController.prototype;

// Use Nest handler identity so URL prefixes, query strings, and renames of paths cannot change the action.
export const auditedHandlers: ReadonlyMap<object, AuditedHandler> = new Map<
  object,
  AuditedHandler
>([
  [auth.logout, { action: AuditAction.SIGN_OUT }],
  [auth.logoutAll, { action: AuditAction.SIGN_OUT_ALL }],
  [teams.createTeam, { action: AuditAction.CREATE_TEAM, entityType: 'Team' }],
  [teams.updateTeam, { action: AuditAction.UPDATE_TEAM, entityType: 'Team' }],
  [
    teams.removeTeam,
    {
      action: AuditAction.DELETE_TEAM,
      entityType: 'Team',
      bodyIdentifier: 'teamId',
    },
  ],
  [
    teams.addMember,
    { action: AuditAction.ADD_TEAM_MEMBER, entityType: 'TeamMember' },
  ],
  [
    teams.removeMember,
    { action: AuditAction.REMOVE_TEAM_MEMBER, entityType: 'TeamMember' },
  ],
  [
    teams.updateMemberRole,
    { action: AuditAction.UPDATE_TEAM_MEMBER_ROLE, entityType: 'TeamMember' },
  ],
  [
    projects.createProject,
    { action: AuditAction.CREATE_PROJECT, entityType: 'Project' },
  ],
  [
    projects.updateProject,
    { action: AuditAction.UPDATE_PROJECT, entityType: 'Project' },
  ],
  [
    projects.deleteProject,
    { action: AuditAction.DELETE_PROJECT, entityType: 'Project' },
  ],
  [
    projects.addMemberToProject,
    { action: AuditAction.ADD_PROJECT_MEMBER, entityType: 'ProjectMember' },
  ],
  [
    projects.removeMemberFromProject,
    { action: AuditAction.REMOVE_PROJECT_MEMBER, entityType: 'ProjectMember' },
  ],
  [
    projects.updateMemberRole,
    {
      action: AuditAction.UPDATE_PROJECT_MEMBER_ROLE,
      entityType: 'ProjectMember',
    },
  ],
  [
    documents.createDocument,
    { action: AuditAction.CREATE_DOCUMENT, entityType: 'Document' },
  ],
  [
    documents.getDocumentById,
    { action: AuditAction.VIEW_DOCUMENT, entityType: 'Document' },
  ],
  [
    documents.updateDocument,
    { action: AuditAction.UPDATE_DOCUMENT, entityType: 'Document' },
  ],
  [
    documents.deleteDocument,
    { action: AuditAction.DELETE_DOCUMENT, entityType: 'Document' },
  ],
]);
