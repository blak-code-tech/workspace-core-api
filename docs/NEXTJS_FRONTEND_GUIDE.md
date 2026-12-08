# Connect a Next.js frontend

Use a Next.js App Router server module to call Workspace Core API on behalf of the current user. The module takes that user's session credentials from your application's session layer. Direct browser clients need a configured origin as described in [Configuration](CONFIGURATION.md). See the [Next.js guide to server and client components](https://nextjs.org/docs/app/getting-started/server-and-client-components#preventing-environment-poisoning).

Run the API locally on port 3000 and set this in the Next.js app's `.env.local`. Start Next.js on a separate port, for example 3001.

```dotenv
WORKSPACE_API_URL=http://localhost:3000
```

Set `WORKSPACE_API_URL` to the API host root. Swagger has its own `/api` path. The server module uses an uncached fetch for user-specific responses. See the [Next.js fetch reference](https://nextjs.org/docs/app/api-reference/functions/fetch).

## Server client

Add this to `lib/workspace-api.ts` in your Next.js app.

```ts
import 'server-only';

type Session = { access_token: string; refresh_token: string };
type Document = {
  id: string;
  projectId: string;
  title: string;
  content: string;
};
type Page<T> = {
  data: T[];
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
};

export class WorkspaceApiError extends Error {
  constructor(readonly status: number) {
    super(`Workspace API returned ${status}`);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = process.env.WORKSPACE_API_URL;
  if (!base) throw new Error('Set WORKSPACE_API_URL on the server');

  const response = await fetch(new URL(path, base), {
    ...init,
    cache: 'no-store',
  });

  if (!response.ok) throw new WorkspaceApiError(response.status);
  return (await response.json()) as T;
}

export function signIn(email: string, password: string) {
  return request<Session>('/auth/sign-in', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

export function refreshSession(refreshToken: string) {
  return request<Session>('/auth/refresh-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
}

export function listDocuments(
  accessToken: string,
  projectId: string,
  cursor?: string,
) {
  const query = new URLSearchParams({ projectId, limit: '20' });
  if (cursor) query.set('cursor', cursor);

  return request<Page<Document>>(`/documents?${query}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
```

## Wire it into your session layer

1. Call `signIn` from your server-side sign-in handler and save the returned pair in your session storage. Give your browser a reference to the server-side session, such as an HTTP-only session cookie with a policy suitable for your deployment.
2. Call `listDocuments` from a server component or server request handler with the active access token and actual project ID. Render `data`, use `pageInfo.hasNextPage` to show a next-page control, and pass `pageInfo.endCursor` for the next request.
3. On an expired access token, serialize refreshes per session, call `refreshSession` once, store the replacement pair, and retry the original read once. If refresh returns `401`, clear the session and prompt for sign-in. For sign-out, revoke the current session in the API using [the documented logout request](API_WALKTHROUGH.md#refresh-and-sign-out) and clear your app session.
4. Use a generic unavailable view for `404`. Show a permission message for `403` and preserve the chosen project scope. Server-side forwarding leaves the API in charge of tenant access.

This example covers the HTTP contract. Your frontend owns cookie settings, CSRF controls, session storage, and the browser-facing sign-in and sign-out handlers. Keep both JWTs server-side. The [permissions guide](PERMISSIONS.md) and [sessions guide](SESSIONS.md) describe the backend behavior.
