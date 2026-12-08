# Automatic audit events

The interceptor observes protected handlers for team and project changes, membership changes, individual document reads and writes, and sign-out. It attributes each event to the authenticated principal. Events can include a target UUID from the successful handler result, or the validated team ID on team removal, and the IP address resolved by Express. Membership events reference a `TeamMember` or `ProjectMember`. Metadata contains only the outcome and HTTP status.

An event represents a handler outcome. Guard rejections occur before the interceptor runs. The interceptor writes on a best-effort basis outside the business transaction, and a failed audit write leaves the HTTP response intact. Process exits, database failures, rollbacks in outer layers, and retries can make the audit record incomplete. Manual admin entries use the existing API and are caller-supplied. Existing rows retain whatever metadata earlier versions stored and should be reviewed separately under the applicable retention policy.

## Authentication events

Successful sign-up, sign-in, and refresh requests record `SIGN_UP`, `SIGN_IN`, and `REFRESH_TOKEN` after the account and session writes succeed. The authentication service supplies the verified user ID. The automatic audit writer stores only the action, actor, valid IP address when available, HTTP status, and outcome. Credentials, tokens, user-agent headers, and raw request data are excluded. Failed public authentication attempts have no corresponding automatic event.

If business mutations and audit records must commit together, write a typed event to the same database transaction or use a transactional outbox. Review read permissions, retention, provenance of manual entries, and delivery guarantees before using these records as a compliance control.
