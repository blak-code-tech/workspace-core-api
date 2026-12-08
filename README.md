# Workspace Core API

Workspace Core API is a backend starter for solo developers and small teams building a team-based SaaS product. It is one modular NestJS 11 REST app backed by Prisma 7 and PostgreSQL.

- **Sessions** for email/password sign-up and sign-in, rotating refresh tokens, and device or account-wide logout.
- **Workspaces** with separate team and project memberships and roles.
- **Documents** with project-scoped reads and writes, author attribution, and soft deletion.
- **API tools** with Swagger, cursor-paginated lists, activity events, and PostgreSQL readiness probes.

## Quick start

Install Node.js 22.12 or later in the 22.x series, pnpm 10.27.0, and Docker with Compose v2. Run these commands from a fresh checkout. If you already have a local `.env`, keep it and use the [configuration guide](docs/CONFIGURATION.md) to update it.

```sh
git clone https://github.com/blak-code-tech/workspace-core-api.git
cd workspace-core-api
cp .env.example .env
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
```

Paste the first value into `JWT_ACCESS_SECRET` and the second into `JWT_REFRESH_SECRET` in `.env`. Keep the example's `DATABASE_URL` for the Compose database on port 5432. The API uses port 3000 by default.

```sh
pnpm install --frozen-lockfile
docker compose up -d postgres
docker compose exec -T postgres pg_isready -h 127.0.0.1 -U workspace_user -d workspace_core
```

Wait for `pg_isready` to report that PostgreSQL is accepting connections. Then generate Prisma Client, apply the checked-in migrations, and start the API.

```sh
pnpm prisma:generate
pnpm exec prisma migrate deploy
pnpm start:dev
```

If another service already uses either port, see the [configuration guide](docs/CONFIGURATION.md).

## Make your first API requests

Open [Swagger](http://localhost:3000/api) and [check database readiness](http://localhost:3000/health/ready). Use **Try it out** in Swagger.

1. Call `POST /auth/sign-up` with `firstName`, `lastName`, `email`, and `password` (at least eight characters). Expect `201` and a token pair.
2. Click **Authorize** and enter the returned `access_token` in the Bearer token field.
3. Call `POST /teams/create` with `{"name":"Demo workspace"}`. Copy the returned team `id`.
4. Call `POST /projects/create` with `{"name":"Launch","teamId":"<team id>"}`. Copy the returned project `id`.
5. Call `POST /documents/create` with `{"title":"Launch checklist","content":"Draft the plan","projectId":"<project id>"}`. Copy the returned document `id`.
6. Call `GET /documents/{id}` with the document ID and the `projectId` query parameter. Expect `200` with the saved document.

See the [copyable curl walkthrough](docs/API_WALKTHROUGH.md) for the request bodies, the expected results, and a refresh and logout example. The API paths in the walkthrough are relative to the host root.

## Developer guides

| Guide                                                                   | What it covers                                                         |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [Configuration](docs/CONFIGURATION.md)                                  | Environment variables, local database, ports, and troubleshooting      |
| [API walkthrough](docs/API_WALKTHROUGH.md)                              | A working account, workspace, project, and document                    |
| [Architecture](docs/ARCHITECTURE.md)                                    | Module boundaries, persistence, and request flow                       |
| [Permissions](docs/PERMISSIONS.md)                                      | Team and project role matrix, membership operations, and scoped errors |
| [Sessions](docs/SESSIONS.md)                                            | Token lifetime, refresh, logout, and the legacy sign-in requirement    |
| [Pagination](docs/PAGINATION.md) and [audit events](docs/AUDIT_LOGS.md) | List and event contracts with requests you can run                     |
| [Next.js integration](docs/NEXTJS_FRONTEND_GUIDE.md)                    | Calling the API from a Next.js server                                  |
| [Development](docs/DEVELOPMENT.md)                                      | Local tests and how to add a team-scoped resource                      |
| [Deployment](docs/DEPLOYMENT.md)                                        | Release migrations, production settings, and health probes             |
| [Preview and tutorial plan](docs/PREVIEW_PLAN.md)                       | Pilot acceptance measures and a tutorial outline                       |

See [Contributing](CONTRIBUTING.md), [Security](SECURITY.md), and the [MIT License](LICENSE).
