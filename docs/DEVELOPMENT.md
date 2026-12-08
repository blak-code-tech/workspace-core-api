# Development

Start with the [quick start](../README.md#quick-start). Run the following commands from the repository root using the Node and pnpm versions listed there.

## Local checks

```sh
pnpm prisma:generate
pnpm exec prisma validate
pnpm lint
pnpm test --runInBand
pnpm build
```

Unit tests use Jest and can run without PostgreSQL. End-to-end tests exercise a Nest app with real PostgreSQL and perform cleanup writes. Point the suite at a separate disposable database. With the quick-start Compose database running, create the test database once.

```sh
docker compose exec -T postgres createdb -U workspace_user workspace_core_test
export TEST_DATABASE_URL='postgresql://workspace_user:workspace_password@127.0.0.1:5432/workspace_core_test'
DATABASE_URL="$TEST_DATABASE_URL" pnpm exec prisma migrate deploy
pnpm test:e2e
unset TEST_DATABASE_URL
```

The E2E setup requires a loopback PostgreSQL URL with a database name ending in `_test` and no query parameters. It supplies its own session-signing keys. The [GitHub Actions workflow](../.github/workflows/ci.yml) defines corresponding build, migration, test, lint, and startup checks against disposable PostgreSQL.

## Change the schema

Against a disposable development database, edit [the schema](../prisma/schema.prisma), generate a migration, and regenerate the client.

```sh
pnpm exec prisma migrate dev --name add_team_labels
pnpm prisma:generate
```

Review the generated SQL and retest against a clean database. `migrate dev` can require a shadow database, so use local development credentials with the needed privileges. For testing prewritten migrations or deploying a build, use `migrate deploy`.

## Add a team-scoped resource

Use a resource such as a team label to practice extending the starter.

1. Add a Prisma model with a required `teamId` relation. If it uses soft deletion, add `deletedAt`. For cursor pagination, include `createdAt` and a unique UUID `id` and index the scope and ordering fields. Review the migration and its effect on existing rows.
2. Add a Nest feature module with a controller, DTOs, and a service, import `PrismaModule` in the feature module, and register the feature in [`AppModule`](../src/app.module.ts). Follow [Teams](../src/teams/teams.module.ts) and [Documents](../src/documents/documents.module.ts) as examples.
3. Accept resource scope and business fields in DTOs. Resolve the actor with `@ActorId()` from [tenant-access.ts](../src/common/tenant-access.ts). Choose which roles may read, create, edit, and delete, then document those decisions.
4. On reads, constrain the database query to the actor's active team membership and the requested resource. On writes, call `requireTeamAccess(db, teamId, actorId, allowedRoles)` within `withTenantWrite` before mutating. A project-owned resource should instead use the active project predicate and `requireProjectAccess`.
5. Return safe response fields and add Swagger metadata for the DTO and scope. If the operation should emit an audit event, extend the handler map with an event name and deliberately limited metadata. See [Audit events](AUDIT_LOGS.md).
6. Verify that authorized users succeed, outsiders and deleted resources return `404`, and lower roles receive `403` for forbidden writes. Include a cross-team ID and a removed membership in your acceptance cases. If you add a list, test a second page at a limit of one.

The [permissions guide](PERMISSIONS.md) documents the existing rules and [the tenant tests](../test/tenant-isolation.e2e-spec.ts) show how those boundaries are exercised.
