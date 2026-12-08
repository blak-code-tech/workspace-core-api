# Audit quick reference

Use `GET /audit-logs/user/:userId` with your access token to read your activity. Platform `ADMIN` and `SUPER_ADMIN` can also use `GET /audit-logs`, `GET /audit-logs/stats`, and `POST /audit-logs`.

See the [audit guide](AUDIT_LOGS.md) for exact filters, permission rules, working curl examples, and which events the API records.
