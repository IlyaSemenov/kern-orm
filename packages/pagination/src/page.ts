import type {
  SelectQuery,
  SelectQueryKind,
  TransformedQuery,
  TransformedQueryState,
} from "kern-orm"
import { requireOrderedRows } from "kern-orm"

import type { ListState, PaginationConfig } from "./limit"
import { checkPositiveInteger, getLimit } from "./limit"

/** Page size policy with an optional count of the whole list and clamping to its final page. */
export type PagePaginationConfig = PaginationConfig &
  ({ total?: false; clampPage?: false } | { total: true; clampPage?: boolean })

/** Request for a numbered page, starting at one. */
export interface PagePaginationParams {
  page?: number | undefined
  /** Requested page size, applied only with a configured maximum. */
  limit?: number | undefined
}

/** A numbered page with its effective size, offset and links. */
export interface NumberedPage<T> {
  items: T[]
  /** Effective page size, even if the page has fewer items. */
  limit: number
  page: number
  offset: number
  /** Previous page number, `undefined` on page one. */
  prevPage: number | undefined
  /** Next page number, `undefined` on or past the last page. */
  nextPage: number | undefined
}

/** A numbered page with totals across the entire list, counting an empty list as one page. */
export interface NumberedPageWithTotal<T> extends NumberedPage<T> {
  totalItems: number
  totalPages: number
}

/** Builds a lazy query for a numbered page with its items and the previous and next page numbers. */
export function paginateByPage<S extends ListState, Kind extends SelectQueryKind>(
  query: SelectQuery<S, Kind>,
  config: PagePaginationConfig & { total?: false },
  params?: PagePaginationParams,
): TransformedQuery<TransformedQueryState<S["table"], NumberedPage<S["result"]>, S["uses"]>, Kind>
/**
 * Returns a numbered page with `totalItems` and `totalPages` for the whole filtered list.
 * The selection must produce one item per row or group, so avoid set-returning functions such as `generate_series`.
 * With `clampPage: true`, a request past the end returns the last page.
 */
export function paginateByPage<S extends ListState>(
  query: SelectQuery<S, "bound">,
  config: PagePaginationConfig & { total: true },
  params?: PagePaginationParams,
): Promise<NumberedPageWithTotal<S["result"]>>
/** Reads a numbered page of a bound query with a runtime choice of totals. */
export function paginateByPage<S extends ListState>(
  query: SelectQuery<S, "bound">,
  config: PagePaginationConfig,
  params?: PagePaginationParams,
): PromiseLike<NumberedPage<S["result"]>>
export function paginateByPage(
  query: SelectQuery<ListState, SelectQueryKind>,
  config: PagePaginationConfig,
  params?: PagePaginationParams,
): unknown {
  requireOrderedRows(query)
  const limit = getLimit(config, params?.limit)
  const page = params?.page === undefined ? 1 : params.page
  checkPositiveInteger("page", page)
  if (config.total) {
    if (!query.db) throw new TypeError("Pagination with totals requires a bound query")
    return readWithTotal(query as SelectQuery<ListState, "bound">, page, limit, config.clampPage)
  }
  if (config.clampPage) throw new TypeError("clampPage requires total")
  const offset = getOffset(page, limit)
  return query
    .offset(offset)
    .limit(limit + 1)
    .transform(items => {
      const more = items.length > limit
      if (more) items.pop()
      return createPage(items, page, limit, offset, more)
    })
}

/** Reads the items and total in one statement, or counts first when clamping makes the offset depend on the total. */
async function readWithTotal(
  query: SelectQuery<ListState, "bound">,
  page: number,
  limit: number,
  clamp = false,
): Promise<NumberedPageWithTotal<unknown>> {
  let totalItems: number
  let items: unknown[]
  let offset: number
  if (clamp) {
    totalItems = await query.count()
    page = Math.min(page, getTotalPages(totalItems, limit))
    offset = getOffset(page, limit)
    items = totalItems === 0 ? [] : await query.offset(offset).limit(limit)
  } else {
    offset = getOffset(page, limit)
    const result = await query.db.$select({
      items: query.offset(offset).limit(limit),
      totalItems: query.count(),
    })
    totalItems = result.totalItems
    items = result.items
  }
  const totalPages = getTotalPages(totalItems, limit)
  return Object.assign(createPage(items, page, limit, offset, page < totalPages), {
    totalItems,
    totalPages,
  })
}

function getTotalPages(totalItems: number, limit: number): number {
  return Math.max(1, Math.ceil(totalItems / limit))
}

function getOffset(page: number, limit: number): number {
  const offset = (page - 1) * limit
  if (!Number.isSafeInteger(offset))
    throw new RangeError("Page offset exceeds the safe integer range")
  return offset
}

function createPage<T>(
  items: T[],
  page: number,
  limit: number,
  offset: number,
  more: boolean,
): NumberedPage<T> {
  if (more && page === Number.MAX_SAFE_INTEGER)
    throw new RangeError("Next page exceeds the safe integer range")
  return {
    items,
    limit,
    page,
    offset,
    prevPage: page > 1 ? page - 1 : undefined,
    nextPage: more ? page + 1 : undefined,
  }
}
