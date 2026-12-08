# Deployment

This path runs the compiled NestJS app on a Node host behind an HTTPS ingress and uses PostgreSQL as a separate service. The Compose service is for local development. Start with a disposable staging database before taking traffic.

## Build and migrate

Prepare a release checkout on Node 22 and the pinned pnpm version. Keep dev dependencies available to the build and release jobs, including the Prisma CLI.

```sh
pnpm install --frozen-lockfile
pnpm exec prisma validate
pnpm build
```

Build generates Prisma Client and compiles the app to `dist/main.js`. Keep the compiled app, generated Prisma Client, and runtime dependencies together when moving the build to the host.

Back up an existing database and verify the restore procedure. In a single per-release job, provide the migration `DATABASE_URL` through the platform secret store and apply checked-in migrations before starting the new app. Give the migration role the schema permissions it needs. The runtime role can have a narrower set.

```sh
pnpm exec prisma migrate deploy
pnpm exec prisma migrate status
```

Review data migrations before deploying them. The sixth migration revokes legacy sessions and changes the session table. Coordinate the cutover so older app instances stop using the old schema, and notify users that they will need to sign in again. Plan rollback with the database change in mind. See [Sessions](SESSIONS.md#upgrading-legacy-sessions).

## Configure the runtime

Inject these settings in the hosting environment. Generate the two signing secrets as shown in [Configuration](CONFIGURATION.md).

| Setting                                   | Production value                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                | `production`                                                                                                                                                                                                                                                                 |
| `DATABASE_URL`                            | Provider connection URL with verified TLS. For example, use a hostname matching the certificate, `sslmode=verify-full`, and `sslrootcert=/path/to/ca.pem` when the provider requires a custom CA. Validate the provider connection for both the release CLI and the runtime. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Independent random keys, shared across replicas of this environment                                                                                                                                                                                                          |
| `PORT`                                    | The port assigned by the host or `3000` if unset                                                                                                                                                                                                                             |
| `CORS_ORIGINS`                            | Exact HTTPS origins for browser clients that call the API directly. Leave empty for backend callers and same-origin requests.                                                                                                                                                |
| `SWAGGER_ENABLED`                         | Leave unset for the production default. If enabled temporarily, restrict access to `/api` and `/api-json` at the ingress.                                                                                                                                                    |

Start the app from the release directory under the host's process supervisor.

```sh
pnpm start:prod
```

## Health probes and release checks

| Probe               | Expected behavior                                                               |
| ------------------- | ------------------------------------------------------------------------------- |
| `GET /health/live`  | `200` when NestJS can serve requests. It does not query PostgreSQL.             |
| `GET /health/ready` | `200` when a read-only database probe succeeds, `503` if it fails or times out. |
| `GET /health`       | Existing route with the same database check as readiness.                       |

Use liveness to detect a stuck process and readiness to gate traffic. Allow a startup grace period so the process can connect to the database. A healthy readiness response confirms connectivity. Use `prisma migrate status` and an API smoke test to verify schema and feature behavior.

From the host, check liveness and readiness before enabling ingress traffic. Use the assigned port if it differs from `3000`.

```sh
curl --fail-with-body --silent --show-error http://127.0.0.1:3000/health/live
curl --fail-with-body --silent --show-error http://127.0.0.1:3000/health/ready
```

Run the [walkthrough](API_WALKTHROUGH.md) on staging over HTTPS with disposable data. Verify membership isolation with a second account, confirm a revoked token returns `401`, and check how the host handles readiness when PostgreSQL is unavailable.

## Operational limits

- The starter includes email/password sign-up but leaves email verification, password recovery, and MFA to the application. Restrict preview access and set ingress rate limits for public auth routes before broader exposure.
- The platform needs TLS termination, secret management, backups and restore verification, logs and alerts, and a migration/recovery procedure.
- Audit events are best-effort activity records. Decide access, retention and delivery requirements before relying on them for compliance. See [Audit events](AUDIT_LOGS.md#coverage-and-delivery).
- Soft deletion hides records through regular API reads. A deployment that needs timed purging, restoration, or data export should define those policies and implement the corresponding workflows.
