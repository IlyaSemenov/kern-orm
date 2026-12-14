# Errors for invalid pagination parameters

[`paginateByCursor`](../docs/orm/extensions/pagination.md) throws a plain `TypeError` for a malformed cursor.
Catching every `TypeError` also hides programming errors such as an unsupported query, and matching the message ties callers to its wording.

Export a dedicated error such as `InvalidCursorError` from `@kern-orm/pagination`.
Use it for invalid or noncanonical base64url, invalid JSON, an unexpected token shape or version, mismatched keys and values rejected by `createKeysetAnchor`.
Preserve the cause when available.
Keep query and configuration errors distinguishable, and document which invalid values can still reach PostgreSQL and fail there.

- Should the error extend `TypeError` to preserve existing `instanceof` checks?
- Should an invalid `page` of `paginateByPage` and an invalid requested `limit` of either helper share a base class such as `InvalidPaginationParamsError` with the cursor error, or have separate errors?
  Both parameters require positive safe integers, while invalid configured `limit` and `maxLimit` are programming errors.

Test the distinction, show how to map invalid input to HTTP 400 in the pagination guide, and add a changeset.
