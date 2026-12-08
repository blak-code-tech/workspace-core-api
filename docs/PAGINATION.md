# Cursor pagination

List responses follow this shape. The cursor fields contain opaque strings for nonempty pages and `null` for empty pages.

```json
{
  "data": [],
  "pageInfo": {
    "hasNextPage": false,
    "hasPreviousPage": false,
    "startCursor": null,
    "endCursor": null
  }
}
```

| Route                          | Required scope                | Default limit |
| ------------------------------ | ----------------------------- | ------------- |
| `GET /teams/user-teams`        | Authenticated account         | 20            |
| `GET /teams/members`           | `teamId`                      | 20            |
| `GET /projects`                | `teamId`                      | 20            |
| `GET /projects/members`        | `projectId`                   | 20            |
| `GET /documents`               | `projectId`                   | 20            |
| `GET /audit-logs`              | Platform admin                | 50            |
| `GET /audit-logs/user/:userId` | Own account or platform admin | 50            |

Use the same scope, filters, and page size while navigating. The `limit` is an integer from 1 to 100. Forward is the default. Pass `endCursor` to move forward when `hasNextPage` is true. Pass `startCursor` with `direction=backward` to move back when `hasPreviousPage` is true. Without a cursor, forward starts at the newest end and backward starts at the oldest end.

The API orders by newest `createdAt` first and uses `id` to break timestamp ties. Page rows stay in that display order in either direction. The result reflects current rows and permissions. It can change as items are added or removed between requests. List responses omit a total count. Invalid cursors return `400`; restart with a request that omits the cursor. Old ID-only cursors require their anchor row to remain visible within the same scope and filters.

## Request the next page

Run these blocks after creating the first document in the [walkthrough](API_WALKTHROUGH.md#create-and-read-a-document), while the Bearer token still works. Create a second document so a one-item page has a successor. Use a new title if you repeat this step.

```sh
curl --fail-with-body --silent --show-error "$base_url/documents/create" \
  -H "Authorization: Bearer $access_token" -H 'Content-Type: application/json' \
  --data "$(jq -n --arg projectId "$project_id" '{projectId:$projectId,title:"Release notes"}')"

first_page=$(curl --fail-with-body --silent --show-error "$base_url/documents" \
  -H "Authorization: Bearer $access_token" --get \
  --data-urlencode "projectId=$project_id" --data-urlencode 'limit=1')
printf '%s\n' "$first_page" | jq '{data: [.data[].title], pageInfo}'
```

```sh
cursor=$(printf '%s' "$first_page" | jq -er '.pageInfo.endCursor')
second_page=$(curl --fail-with-body --silent --show-error "$base_url/documents" \
  -H "Authorization: Bearer $access_token" --get \
  --data-urlencode "projectId=$project_id" --data-urlencode 'limit=1' \
  --data-urlencode "cursor=$cursor")
printf '%s\n' "$second_page" | jq '{data: [.data[].title], pageInfo}'
```

On a new project from the walkthrough, the first page shows `Release notes` with `hasNextPage: true`. The second shows `Launch checklist` with `hasPreviousPage: true`.

You can use the start cursor from the second page to go back.

```sh
cursor=$(printf '%s' "$second_page" | jq -er '.pageInfo.startCursor')
curl --fail-with-body --silent --show-error "$base_url/documents" \
  -H "Authorization: Bearer $access_token" --get \
  --data-urlencode "projectId=$project_id" --data-urlencode 'limit=1' \
  --data-urlencode "cursor=$cursor" --data-urlencode 'direction=backward'
```
