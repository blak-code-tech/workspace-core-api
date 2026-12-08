# API walkthrough

Complete the [quick start](../README.md#quick-start). These examples use curl, jq, and a POSIX shell. Run the blocks in order in the same terminal. Use a local or disposable API instance.

```sh
base_url=${BASE_URL:-http://localhost:3000}
email="demo-$(date +%s)-$$@example.test"
password='local-demo-passphrase'
curl --fail-with-body --silent --show-error "$base_url/health/ready"
```

Readiness returns HTTP `200` with `status: "ok"` and `database.status: "up"` under `details`.

## Sign up

Use `POST /auth/sign-up` with a `SignUpDto`. Keep the two credentials available for this walkthrough.

```sh
session=$(curl --fail-with-body --silent --show-error "$base_url/auth/sign-up" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg email "$email" --arg password "$password" \
    '{firstName:"Demo",lastName:"Owner",email:$email,password:$password}')")
access_token=$(printf '%s' "$session" | jq -er '.access_token')
refresh_token=$(printf '%s' "$session" | jq -er '.refresh_token')
```

Sign-up returns `201` with `access_token` and `refresh_token`. Use only the access token in the Bearer header. The profile's `sub` is your user ID.

```sh
curl --fail-with-body --silent --show-error "$base_url/auth/profile" \
  -H "Authorization: Bearer $access_token"
```

## Create a team and project

Use `CreateTeamDto` and `CreateProjectDto` on these routes. Both return `201` and an object with an `id`. Creating a team makes you its `OWNER`. Creating a project gives you its project `ADMIN` role.

```sh
team=$(curl --fail-with-body --silent --show-error "$base_url/teams/create" \
  -H "Authorization: Bearer $access_token" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg name "Demo workspace $email" '{name:$name}')")
team_id=$(printf '%s' "$team" | jq -er '.id')

project=$(curl --fail-with-body --silent --show-error "$base_url/projects/create" \
  -H "Authorization: Bearer $access_token" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg teamId "$team_id" '{name:"Launch",teamId:$teamId}')")
project_id=$(printf '%s' "$project" | jq -er '.id')
```

## Create and read a document

Send a `CreateDocumentDto` to `POST /documents/create`. The response is `201`. The app derives the author from the authenticated account. The read below returns `200` with the saved fields.

```sh
document=$(curl --fail-with-body --silent --show-error "$base_url/documents/create" \
  -H "Authorization: Bearer $access_token" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg projectId "$project_id" \
    '{title:"Launch checklist",content:"Draft the plan",projectId:$projectId}')")
document_id=$(printf '%s' "$document" | jq -er '.id')

curl --fail-with-body --silent --show-error "$base_url/documents/$document_id" \
  -H "Authorization: Bearer $access_token" \
  --get --data-urlencode "projectId=$project_id"
```

Run the [pagination example](PAGINATION.md#request-the-next-page) or [audit example](AUDIT_LOGS.md#list-your-events) now to reuse the active session.

## Refresh and sign out

The refresh request takes `refreshToken` in the JSON body. Replace both credentials after `200`. Logout takes the refresh credential for the same session as the Bearer access token and returns `200`.

```sh
session=$(curl --fail-with-body --silent --show-error "$base_url/auth/refresh-token" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg refreshToken "$refresh_token" '{refreshToken:$refreshToken}')")
access_token=$(printf '%s' "$session" | jq -er '.access_token')
refresh_token=$(printf '%s' "$session" | jq -er '.refresh_token')

curl --fail-with-body --silent --show-error "$base_url/auth/logout" \
  -H "Authorization: Bearer $access_token" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg refreshToken "$refresh_token" '{refreshToken:$refreshToken}')"

curl --silent --show-error --output /dev/null --write-out '%{http_code}\n' \
  "$base_url/auth/profile" -H "Authorization: Bearer $access_token"
```

The last request returns `401` because logout revoked the device session. Sign back in with the same credentials using [the sign-in example](SESSIONS.md#sign-in-and-account-wide-logout).

## Where to go next

The [permissions guide](PERMISSIONS.md) lists membership and write routes. The [deployment guide](DEPLOYMENT.md) covers environment settings, migrations, and probes for a hosted instance.
