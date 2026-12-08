# Configuration

Run the API and Prisma commands from the repository root so they load `.env`. Shell variables supplied by your runtime take precedence. Keep `.env` out of version control. Use the [example environment file](../.env.example) as a field reference.

| Variable             | Behavior                                                                                                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | Required PostgreSQL URL for the app and Prisma CLI. The local Compose service uses `postgresql://workspace_user:workspace_password@localhost:5432/workspace_core`. Percent-encode special characters in credentials. |
| `JWT_ACCESS_SECRET`  | Required access-token signing key. Generate 32 random bytes and encode them as unpadded Base64URL.                                                                                                                   |
| `JWT_REFRESH_SECRET` | Required refresh-token signing key in the same format. Generate it independently.                                                                                                                                    |
| `PORT`               | API listener port. Defaults to `3000`.                                                                                                                                                                               |
| `CORS_ORIGINS`       | Optional comma-separated HTTP(S) origins, such as `http://localhost:3001`. Use only scheme, hostname and optional port. Leave empty when calling the API from the same origin, a server or curl.                     |
| `SWAGGER_ENABLED`    | `true` or `false`. Defaults to enabled outside production and disabled when `NODE_ENV=production`. When enabled, Swagger is at `/api` and OpenAPI JSON is at `/api-json`.                                            |
| `NODE_ENV`           | Set to `production` for deployment. It changes the Swagger default and requires verified TLS for remote PostgreSQL.                                                                                                  |
| `TEST_DATABASE_URL`  | Used only by end-to-end tests. Must point to a disposable loopback database ending in `_test` and have no query parameters.                                                                                          |

Generate each signing secret with a separate invocation.

```sh
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
```

The resulting values have 43 characters. Startup checks both keys and rejects identical, malformed, and low-entropy values. Store deployed values in the platform's secret store and use the same pair across instances in a single environment. See [sessions](SESSIONS.md) for the effect of changing keys.

## Local PostgreSQL

The [Compose file](../docker-compose.yml) runs PostgreSQL 16 for development and publishes the port on IPv4 loopback. If port 5432 is in use, change the host-port mapping in your local Compose configuration and update `DATABASE_URL` to match. You can also point `DATABASE_URL` at an existing local PostgreSQL instance and apply the same generation and migration commands.

```sh
docker compose ps
docker compose exec -T postgres pg_isready -h 127.0.0.1 -U workspace_user -d workspace_core
pnpm exec prisma migrate status
```

- An unreachable database usually means that the container is still starting, the host port differs, or an existing volume was initialized with different credentials.
- If Prisma Client is missing or stale, run `pnpm prisma:generate`. If the database lacks tables, run `pnpm exec prisma migrate deploy`.
- If port 3000 is already in use, set `PORT=3001` in `.env` and update your Swagger, curl and frontend URLs.
- If the browser blocks a cross-origin call, check the browser app's exact origin against `CORS_ORIGINS`. A successful curl request does not exercise browser CORS.
- Stop the local database with `docker compose stop postgres`. The named volume keeps your data across stops.

See [deployment](DEPLOYMENT.md#configure-the-runtime) for verified database TLS and production settings.
