import { Buffer } from "node:buffer"

import type {
  ListQueryState,
  QueryBinding,
  RowWithSortKeyText,
  SelectQuery,
  SortKeyText,
  TransformedQueryOf,
} from "kern-orm"
import { requireOrderedRows, reverseOrderBy, toSortKeyValues, withSortKeyText } from "kern-orm"

import type { PaginationConfig } from "./limit"
import { getLimit } from "./limit"

/** Request for a cursor page, starting at the beginning without a cursor. */
export interface CursorPaginationParams {
  /** A previous or next cursor of a page of this list. */
  cursor?: string | undefined
  /** Requested page size, applied only with a configured maximum. */
  limit?: number | undefined
}

/** Items in list order and the cursors of adjacent pages. */
export interface CursorPage<T> {
  items: T[]
  /** Effective page size, even if the page has fewer items. */
  limit: number
  /** Cursor for the previous page, `undefined` on the first page or an empty page. */
  prevCursor: string | undefined
  /** Cursor for the next page, `undefined` on the last page or an empty page. */
  nextCursor: string | undefined
}

/**
 * Builds a lazy query of one page in the original order, including on a backward request.
 *
 * Sort by columns that tell every row apart, as for `after`, and leave the limit and offset unset.
 * The cursors expose the PostgreSQL text of those columns, even when the selection omits them.
 * Apply access filters on every request.
 */
export function paginateByCursor<S extends ListQueryState, Binding extends QueryBinding>(
  query: SelectQuery<S, Binding>,
  config: PaginationConfig,
  params?: CursorPaginationParams,
): TransformedQueryOf<S, CursorPage<S["result"]>, Binding> {
  requireOrderedRows(query)
  const limit = getLimit(config, params?.limit)
  const cursor = params?.cursor
  let reverse = false
  if (cursor !== undefined) {
    const decoded = decodeCursor(cursor)
    reverse = decoded.reverse
    if (reverse) query = reverseOrderBy(query)
    let values
    try {
      values = toSortKeyValues(query, decoded.sortKeyText)
    } catch (cause) {
      if (cause instanceof TypeError) throw new TypeError("Invalid pagination cursor", { cause })
      throw cause
    }
    query = query.after(values)
  }
  return withSortKeyText(query.limit(limit + 1)).transform(rows =>
    finalizePage(rows, limit, cursor !== undefined, reverse),
  )
}

/** Reads the direction and the text of the sort columns of a versioned token, rejecting noncanonical base64 and invalid UTF-8 too. */
function decodeCursor(cursor: string): { reverse: boolean; sortKeyText: SortKeyText } {
  let token: unknown
  if (typeof cursor === "string") {
    const json = Buffer.from(cursor, "base64url").toString()
    if (Buffer.from(json).toString("base64url") === cursor) {
      try {
        token = JSON.parse(json)
      } catch {
        // Invalid JSON and an unexpected shape have the same error.
      }
    }
  }
  if (
    !Array.isArray(token) ||
    token.length !== 3 ||
    token[0] !== 1 ||
    typeof token[1] !== "boolean"
  ) {
    throw new TypeError("Invalid pagination cursor")
  }
  // toSortKeyValues checks the shape, exact keys and text against the query.
  return { reverse: token[1], sortKeyText: token[2] }
}

function encodeCursor(reverse: boolean, sortKeyText: SortKeyText): string {
  return Buffer.from(JSON.stringify([1, reverse, sortKeyText])).toString("base64url")
}

/** Drops the lookahead before reversing, so that both boundaries belong to displayed items. */
function finalizePage<T>(
  rows: RowWithSortKeyText<T>[],
  limit: number,
  anchored: boolean,
  reverse: boolean,
): CursorPage<T> {
  const more = rows.length > limit
  if (more) rows.pop()
  if (reverse) rows.reverse()
  const items: T[] = []
  for (const row of rows) items.push(row.item)
  // The return link is based on the request. Concurrent changes can empty either page.
  return {
    items,
    limit,
    prevCursor:
      rows.length && (reverse ? more : anchored)
        ? encodeCursor(true, rows[0]!.sortKeyText)
        : undefined,
    nextCursor:
      rows.length && (reverse || more)
        ? encodeCursor(false, rows[rows.length - 1]!.sortKeyText)
        : undefined,
  }
}
