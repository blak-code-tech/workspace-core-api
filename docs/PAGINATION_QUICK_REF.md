# Pagination quick reference

- Start with `?limit=20` and the scope query for the endpoint.
- Next page uses `pageInfo.endCursor` as `cursor`.
- Previous page uses `pageInfo.startCursor` as `cursor` with `direction=backward`.
- Keep the scope and filters the same between requests. Use the page flags to decide whether to offer another page.

The [pagination guide](PAGINATION.md) lists supported routes, limits, response fields, and working examples.
