# Contributing

Follow the [quick start](README.md#quick-start) and [development guide](docs/DEVELOPMENT.md) to run the app and its tests. The [architecture guide](docs/ARCHITECTURE.md) maps the modules and the [permissions guide](docs/PERMISSIONS.md) describes the tenant boundaries.

- For a bug report, share the revision, Node and PostgreSQL versions, expected behavior, and a minimal example with disposable data. Remove credentials, tokens, customer data, and raw connection strings.
- For a pull request, describe the behavior change, list the commands you ran, and flag migrations or client changes. Update the relevant DTO examples and guides when the API contract changes.
- For changes to authentication, tenant access, or pagination, verify the affected behavior against disposable PostgreSQL. Use the local test commands in the [development guide](docs/DEVELOPMENT.md#local-checks).
- Report suspected vulnerabilities privately using the process in [Security](SECURITY.md).
