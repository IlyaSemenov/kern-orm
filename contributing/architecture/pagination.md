# Pagination

`packages/pagination/` provides `@kern-orm/pagination`, an [extension of the ORM](../decisions/packages/extension-packages.md).
Its entry point exports `paginateByCursor`, `paginateByPage` and the types of their configurations, request parameters and results.

## Compatibility

The package requires `kern-orm` as a [peer](compatibility.md).
It imports `requireOrderedRows`, `reverseOrderBy`, `toSortKeyValues`, and `withSortKeyText` from its root and calls `after`, `limit`, `offset`, `transform`, `count` and `db.$select` through the queries of the application.
The application and the extension must resolve the same copy of `kern-orm` for the [standalone functions](queries.md#query-objects) to accept the application's queries.
The package takes a query of `ListQueryState` and reads only `result` of its [state](compatibility.md#public-and-internal-types).
A page by cursor and a numbered page without totals are queries of `TransformedQueryOf`, which keeps the table, the binding (`QueryBinding`) and the uses of relations; a page with totals is a promise.

## List queries

- Both functions require [ordered rows](queries/sorting.md) and a deterministic order supplied by the caller.
  A row lock would also lock the extra row.
- The configured limit is required and a requested limit applies only with a configured maximum, which caps either limit.
  Page numbers and sizes must be positive safe integers and the effective size must allow one more row.
- A cursor page or a numbered page without totals is a [query of transform](queries/results.md#converting-results), bound or unbound like the input, with the finalizer applied on each execution, including a nested one.
  It fetches up to one more row than the limit, including its mappings and nested selections.
  The callback of `map` of the list receives the rows as they are fetched, so its array holds the extra row, and for a previous cursor its index follows the reversed order.
  A new request must use the same list and order ([decision](../decisions/queries/pages-of-a-list.md)).

## Cursor pages

- A token is unpadded base64url of UTF-8 JSON `[1, reverse, sortKeyText]` with the format version, a Boolean and the [text of the sort columns](queries/sorting.md#text-of-sort-columns) by the key of the column or of its selected field.
  Only `undefined` requests the beginning.
  Invalid encoding, structure, version or text of the wrong shape throw `TypeError`, and PostgreSQL validates the contents of the text.
  The token authenticates nothing and reveals all sort values.
- The query reverses the order only for a previous cursor, then filters with `after` of the restored operands.
  The finalizer discards the extra row and restores the original order before taking values of the first row for the previous cursor and the last row for the next one.
  An empty page has neither cursor.
  The extra row determines the link in the requested direction and the presence of the incoming cursor determines the return link, even when the list has changed.

## Numbered pages

- The offset is `(page - 1) * limit` and must be a safe integer.
  The previous number is one less than the effective page above one, also for a page past the end.
  The next number is one more when there is an extra row or the page precedes the final one.
- Totals require a bound query and return a promise.
  The selection must preserve the number of rows or groups because [`count`](queries/aggregates.md#aggregate-functions) can skip set-returning functions in the selection.
  The count of the unrestricted list and the items run together through `$select` unless `clampPage` requires the count first.
  Clamping requires totals, caps the page at the final page and omits the second statement for an empty list.
  An empty list has one page.
  The two statements share the ambient transaction and need a stable snapshot to agree under concurrent writes.
