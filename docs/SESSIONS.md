# Sessions

Use two independently generated signing keys as described in [Configuration](CONFIGURATION.md). Access JWTs authenticate requests. Refresh JWTs renew sessions. The app verifies token type and signature with the corresponding key, checks the account and session in PostgreSQL, and stores only the current refresh token's digest.

| Request                    | Body                                         | Bearer access token | Success                                                                      |
| -------------------------- | -------------------------------------------- | ------------------- | ---------------------------------------------------------------------------- |
| `POST /auth/sign-up`       | `firstName`, `lastName`, `email`, `password` | None required       | `201` with token pair                                                        |
| `POST /auth/sign-in`       | `email`, `password`                          | None required       | `200` with token pair                                                        |
| `POST /auth/refresh-token` | `refreshToken`                               | None required       | `200` with replacement pair                                                  |
| `GET /auth/profile`        | None                                         | Required            | `200` with `sub`, `email`, `firstName`, `lastName`, `role`, `iat`, and `exp` |
| `POST /auth/logout`        | `refreshToken` from the same session         | Required            | `200` with a message                                                         |
| `POST /auth/logout-all`    | None                                         | Required            | `200` with a message and revoked-session count                               |

Token pairs use `access_token` and `refresh_token` in responses. Set `Authorization: Bearer <access_token>` on protected requests.

Sign-up uses the four fields listed above and always assigns the platform `USER` role. The API ignores extra fields in request DTOs. Provision platform administrators through a trusted administrative process.

## Expiry and rotation

- An access token expires after 15 minutes. A refresh token expires after seven days. A successful exchange extends the session and issues a fresh pair.
- Each refresh credential can be exchanged once. If several requests refresh together, only one exchange succeeds. Clients should share a single refresh operation per session and replace both stored credentials together. An earlier access token can continue working until its original expiry while its session remains active.
- Logout revokes the device session. Logout-all revokes all current sessions for the account. Once revoked, existing access and refresh credentials for those sessions are rejected.
- If no valid refresh credential remains, clear the client session and ask the user to sign in again. Review your client's token storage and transport together with its CSRF and origin policy. Exclude credentials from logs and tracing.

## Upgrading legacy sessions

The sixth migration, [`20260108120000_rotate_session_credentials`](../prisma/migrations/20260108120000_rotate_session_credentials/migration.sql), keeps historical session rows, revokes legacy sessions, and renames the old token storage field. Existing users must sign in again after the upgrade. Notify users before deploying this migration. A signing-key change also requires a coordinated rollout and clients may need to reauthenticate, depending on which key changed and whether refresh is available.

## Sign in and account-wide logout

Use the `base_url`, `email`, and `password` variables from the [walkthrough](API_WALKTHROUGH.md), or set them for another test account.

```sh
session=$(curl --fail-with-body --silent --show-error "$base_url/auth/sign-in" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg email "$email" --arg password "$password" \
    '{email:$email,password:$password}')")
access_token=$(printf '%s' "$session" | jq -er '.access_token')

curl --fail-with-body --silent --show-error --request POST "$base_url/auth/logout-all" \
  -H "Authorization: Bearer $access_token"
```

Use a disposable account when trying logout-all. It ends all active sessions for that account.
