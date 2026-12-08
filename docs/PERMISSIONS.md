# Permissions

The Bearer access token identifies the caller. A request selects a resource using its path, query, or DTO. A separate target `userId` is required when adding a member. For role changes and removals, use the membership row ID. Use these inputs without legacy actor fields such as `actionMemberId`, `requestUserId`, `addedBy`, or `authorId`.

## Team roles

| Operation                           | `OWNER`                               | `ADMIN`                  | `MEMBER`                |
| ----------------------------------- | ------------------------------------- | ------------------------ | ----------------------- |
| Read the team and its members       | Yes                                   | Yes                      | Yes                     |
| List projects in the team           | Own project memberships               | Own project memberships  | Own project memberships |
| Update the team or create a project | Yes                                   | Yes                      |                         |
| Add, change, or remove team members | Can manage `ADMIN` and `MEMBER` roles | Can manage `MEMBER` only |                         |
| Remove the team                     | Yes                                   |                          |                         |

Any active account can create a team and become its `OWNER`. Membership management cannot modify the owner or the acting user's own membership. Team ownership has no transfer endpoint. A new project grants project `ADMIN` to its creator and the team owner.

## Project roles

Project and document access requires active membership in both the parent team and the project, including for team owners, team admins, and platform admins. A project's membership can be granted only to an active member of its parent team. Removing someone from a team removes their project grants in that team. Adding them back requires fresh project grants.

| Operation                                          | `ADMIN` | `EDITOR` | `VIEWER` |
| -------------------------------------------------- | ------- | -------- | -------- |
| Read the project, members and documents            | Yes     | Yes      | Yes      |
| Create and update documents                        | Yes     | Yes      |          |
| Delete documents                                   | Yes     |          |          |
| Update/delete the project and manage project roles | Yes     |          |          |

## Route and input reference

All routes below require the Bearer access token. The [walkthrough](API_WALKTHROUGH.md) shows the creation sequence. For member adds, get the target account ID from that person's `GET /auth/profile` response (`sub`). The add response contains the membership `id` used for role changes and removal. Active members can also find membership IDs through list endpoints.

| Method and route                     | Inputs                                                                      |
| ------------------------------------ | --------------------------------------------------------------------------- |
| `GET /teams/user-teams`              | Pagination query                                                            |
| `GET /teams/:id`                     | Team ID in path                                                             |
| `GET /teams/members`                 | `teamId` and pagination query                                               |
| `PATCH /teams/:id`                   | Team ID in path. Body with `name` and `description`                         |
| `POST /teams/add-member`             | Body with `teamId`, `userId`, `role`                                        |
| `PATCH /teams/update-member-role`    | Body with `teamMemberId`, `role`                                            |
| `DELETE /teams/remove-member`        | Body with `teamMemberId`                                                    |
| `DELETE /teams/remove`               | Body with `teamId`                                                          |
| `GET /projects`                      | `teamId` and pagination query                                               |
| `GET /projects/:id`                  | Project ID in path                                                          |
| `GET /projects/members`              | `projectId` and pagination query                                            |
| `PUT /projects/:id`                  | Project ID in path. Body with `name` and optional `description`             |
| `POST /projects/add-member`          | Body with `projectId`, `userId`, `role`                                     |
| `PATCH /projects/update-member-role` | Body with `projectMemberId`, `role`                                         |
| `DELETE /projects/remove-member`     | Body with `projectMemberId`                                                 |
| `DELETE /projects/remove`            | Body with `projectId`                                                       |
| `GET /documents`                     | `projectId` and pagination query                                            |
| `GET /documents/:id`                 | Document ID in path and `projectId` in query                                |
| `PATCH /documents/:id`               | Document ID in path. Body with `projectId`, `title`, and optional `content` |
| `DELETE /documents/:id`              | Document ID in path. Body with `projectId`                                  |

Successful deletes return `204`. For the project members and document GET routes, use query parameters. Those routes also accept a legacy `projectId` GET body, which browsers and some proxies do not support.

### Grant access to an existing account

Using the IDs from the [walkthrough](API_WALKTHROUGH.md), set `member_user_id` to a different active account's profile `sub`. The owner can add them as a team `MEMBER` and then as a project `VIEWER`.

```sh
curl --fail-with-body --silent --show-error "$base_url/teams/add-member" \
  -H "Authorization: Bearer $access_token" -H 'Content-Type: application/json' \
  --data "$(jq -n --arg teamId "$team_id" --arg userId "$member_user_id" \
    '{teamId:$teamId,userId:$userId,role:"MEMBER"}')"

curl --fail-with-body --silent --show-error "$base_url/projects/add-member" \
  -H "Authorization: Bearer $access_token" -H 'Content-Type: application/json' \
  --data "$(jq -n --arg projectId "$project_id" --arg userId "$member_user_id" \
    '{projectId:$projectId,userId:$userId,role:"VIEWER"}')"
```

Both requests return `201`. With their own access token, the new project member can read the document and receives `403` when trying to edit it.

## Status codes and platform roles

- `400` indicates validation or input errors, such as a missing scope ID or an attempt to add a project member who has no team membership.
- `401` indicates missing or invalid credentials on a protected route.
- `403` indicates that the resource is accessible but the operation requires a different role.
- `404` is used for missing, soft-deleted, or inaccessible resources. A document with a mismatched project ID also returns `404`.
- `409` can indicate a write conflict after bounded retries. Refresh the membership state before retrying a conflicting request.

Platform roles are separate from workspace grants. Public sign-up always assigns platform `USER`. Platform `ADMIN` and `SUPER_ADMIN` can use privileged [audit endpoints](AUDIT_LOGS.md). Platform `MANAGER` has the same audit access as `USER`. Use a trusted administrative process if your application needs to provision platform administrators.
