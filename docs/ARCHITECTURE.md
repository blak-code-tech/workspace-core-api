# Architecture

Workspace Core API runs as a single NestJS process. Express serves the REST routes, class-validator checks DTO inputs, and Prisma talks to PostgreSQL through the `pg` adapter. Swagger describes the REST API. The current controllers use unprefixed routes such as `/auth/profile` and `/teams/create`, while Swagger is served separately at `/api`.

| Module                                                                                | Responsibility                                                                             |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [Auth](../src/auth/auth.module.ts) and [Users](../src/users/users.module.ts)          | Accounts, password hashing, JWT issuance, session validation, and the current-user profile |
| [Teams](../src/teams/teams.module.ts)                                                 | Workspace creation, team membership, and team-level roles                                  |
| [Projects](../src/projects/projects.module.ts)                                        | Team-owned projects and project-level memberships                                          |
| [Documents](../src/documents/documents.module.ts)                                     | Project-owned documents, author attribution, and scoped reads and writes                   |
| [Audit logs](../src/audit-logs/audit-logs.module.ts)                                  | Automatic handler events and authorized audit queries                                      |
| [Prisma](../src/prisma/prisma.module.ts) and [Health](../src/health/health.module.ts) | Database lifecycle and liveness/readiness probes                                           |

## Request flow

1. The global auth guard checks the Bearer access token on protected routes and resolves the active PostgreSQL session and account into a principal. Routes marked `@Public()` can run without a Bearer token.
2. Controllers validate operation-specific inputs and use `@ActorId()` in tenant routes to pass the principal's user ID to the service.
3. Services resolve tenant scope and roles through [shared access helpers](../src/common/tenant-access.ts). A project or document query follows membership through the containing team. Tenant mutations authorize and write in the same serializable transaction, with bounded conflict retries.
4. Selected handlers emit [audit events](AUDIT_LOGS.md). Automatic audit writes run on a best-effort basis outside the business transaction.

## Data model

A `User` can belong to several `Team` records through `TeamMember`. A `Project` belongs to one team. `ProjectMember` grants access to individual projects and is effective only while the user belongs to the parent team. A `Document` belongs to a project and records its author. A `RefreshToken` row represents a device session and stores a digest of its current refresh credential.

Soft-deleted teams, projects, and documents disappear from normal access paths. Team deletion marks the team and its children deleted. Project deletion makes its documents inaccessible through the parent scope. Membership removal deletes the relevant grant records. See the [Prisma schema](../prisma/schema.prisma) and [permission matrix](PERMISSIONS.md).
