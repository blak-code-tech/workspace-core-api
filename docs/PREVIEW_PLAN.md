# Preview and tutorial plan

Use the repository as the review surface. Keep preview data disposable and any tester names or credentials in a private channel. These checkpoints are proposed and need evidence before advancing.

| Stage              | Work                                                                                                                                                                                                                                           | Acceptance                                                                                                                                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository preview | Review the README and guides against the proposed release revision. Run the quick start from a clean checkout with the Compose PostgreSQL 16 service. Open Swagger, run the curl guide, and capture command outcomes.                          | A reviewer reaches the first successful document read in one session with no changes to source code. Every required command and link works. Record the GitHub Actions run for that revision.                                                                              |
| Private pilot      | Verify that public signup creates only standard platform accounts. Invite two or three solo developers or small-team maintainers to scaffold a sample API and extend it with one team-scoped resource. Use disposable accounts and workspaces. | At least two testers complete sign-up through document read in 20 minutes or less. Record edits they needed to make, time to first document, authorization errors they encountered, and whether they added a scoped resource with the guide. Resolve blockers and retest. |
| Release review     | Review pilot evidence, licensing and metadata, follow-up issues, and known limits. Re-run the clean-start and staging checks on the intended revision and prepare release notes.                                                               | Maintainer approval, matching MIT license and package metadata, a green CI run, and a verified hosted smoke test before public release.                                                                                                                                   |

## Tutorial outline

1. Explain the sample product and show the relationship between users, teams, projects, and documents.
2. Start PostgreSQL, generate Prisma Client, apply migrations, and open Swagger.
3. Sign up, create the first project and document, and page through documents.
4. Add a second account as a project viewer. Show a successful read, a forbidden write, and access removal with the response codes.
5. Refresh and revoke a device session, then inspect the developer's own audit events.
6. Add a simple team label and test it with users from two teams. End with the release and readiness checklist.
