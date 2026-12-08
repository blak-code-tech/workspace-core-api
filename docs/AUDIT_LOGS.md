# Audit events

Audit events give users access to their activity history and platform administrators access to broader activity records. Use the Bearer access token on every audit route.

| Route                          | Access                                             | Inputs                                                                                            |
| ------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GET /audit-logs/user/:userId` | The named user, platform `ADMIN`, or `SUPER_ADMIN` | Path user ID and optional filters                                                                 |
| `GET /audit-logs`              | Platform `ADMIN` or `SUPER_ADMIN`                  | Optional filters across users                                                                     |
| `GET /audit-logs/stats`        | Platform `ADMIN` or `SUPER_ADMIN`                  | Optional `userId`, `startDate`, `endDate`                                                         |
| `POST /audit-logs`             | Platform `ADMIN` or `SUPER_ADMIN`                  | JSON body with `userId` and `action`. Optional `entityType`, `entityId`, `ipAddress`, and `meta`. |

List filters include `action`, `entityType`, `entityId`, `startDate`, and `endDate`. The all-user list also accepts `userId`. For date bounds use ISO 8601 timestamps with a timezone, such as `2026-01-08T00:00:00Z`. Bounds are inclusive. The lists use [cursor pagination](PAGINATION.md) with a default limit of 50. Stats returns `total` and `actionStats`, an object keyed by action.

## List your events

Use a live access token from the [walkthrough](API_WALKTHROUGH.md). After creating the team, list the associated event for your account.

```sh
profile=$(curl --fail-with-body --silent --show-error "$base_url/auth/profile" \
  -H "Authorization: Bearer $access_token")
user_id=$(printf '%s' "$profile" | jq -er '.sub')

curl --fail-with-body --silent --show-error "$base_url/audit-logs/user/$user_id" \
  -H "Authorization: Bearer $access_token" --get \
  --data-urlencode 'action=CREATE_TEAM' --data-urlencode "entityId=$team_id"
```

A recorded event has `action: "CREATE_TEAM"`, `entityType: "Team"`, the team ID in `entityId`, and `meta: {"outcome":"success","httpStatus":201}`. A regular user requesting a different user's audit history receives `403`.

### Administrator queries

Set `admin_access_token` to a platform administrator's access token before running these examples.

```sh
curl --fail-with-body --silent --show-error "$base_url/audit-logs" \
  -H "Authorization: Bearer $admin_access_token" --get \
  --data-urlencode "userId=$user_id" --data-urlencode 'action=CREATE_TEAM' \
  --data-urlencode 'limit=10'

curl --fail-with-body --silent --show-error "$base_url/audit-logs/stats" \
  -H "Authorization: Bearer $admin_access_token" --get \
  --data-urlencode "userId=$user_id"
```

Manual inserts return `201` and the created row. The literals for `action` are declared in [the enum](../src/audit-logs/enums/audit-action.enum.ts). The API lets a platform administrator supply the subject and metadata. Reserve manual writes for trusted administrative workflows and keep sensitive data out of them.

## Coverage and delivery

Automatic events include successful sign-up, sign-in, and refresh; sign-out handlers; team and project changes; membership changes; and individual document reads and writes. Check the [handler registry](../src/audit-logs/interceptors/audited-handlers.ts) and [auth service](../src/auth/auth.service.ts) for the current coverage. The existence of an action in the enum does not guarantee an automatic event for it.

Public auth records derive the actor from the completed account or session operation. The interceptor records recognized protected handler outcomes, including some validation and authorization failures after the guard. Requests rejected by the guard and failed public auth attempts have no corresponding automatic event. A recognized event can include a safe actor and entity ID and an IP resolved by the server. Automatic metadata is limited to `outcome` and `httpStatus`. It does not include raw request bodies, credentials, document content, or raw error text.

The application writes events on a best-effort basis outside the business transaction. A write failure leaves the handler result intact, so event history can be incomplete. Earlier rows and manual entries may contain broader caller-supplied metadata. Review access and retention of those records. A use case that needs guaranteed delivery or stronger provenance requires additional design, such as a transactional outbox.
