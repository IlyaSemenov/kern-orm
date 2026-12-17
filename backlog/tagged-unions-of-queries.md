# Tagged unions of queries

A query of the rows of several queries of different fields, also of different tables, combined by `UNION ALL` and tagged by the key of their query, which sorts, filters, and paginates them together.

An application shows the discussion of a task as one feed in the order of creation, of the messages of the task, each with its author, and of its events, each with its actor, of two tables whose `id` is a UUIDv7.
It loads the whole feed with one `$select` of the two queries and merges the two lists, each sorted by `id`, in code, which needs nothing new.
A page of the feed, such as the 50 items before a cursor, needs the order, the filter of the cursor, and the limit to apply to the combined rows: two queries limited apart give a page only by fetching a page of each and trimming them in code.

## Proposed API

A proposal, to be challenged:

```ts
const feed = await db
  .$unionAll({
    message: db.taskMessage
      .where({ taskId })
      .select("id", "createdAt", "content", "editedAt", message => ({
        author: message.author.select("id", "name"),
      })),
    event: db.taskEvent.where({ taskId }).select("id", "createdAt", "type", "payload", event => ({
      actor: event.actor.select("id", "name"),
    })),
  })
  .orderBy({ id: "desc" })
  .after({ id: cursor })
  .limit(50)
// feed: (
//   | { kind: "message"; id: string; createdAt: Date; content: string; editedAt: Date | null; author: { id: string; name: string } }
//   | { kind: "event"; id: string; createdAt: Date; type: TaskEventType; payload: TaskEventPayload; actor: { id: string; name: string } }
// )[]
```

- `$unionAll` of a `Db` gives a bound query and `$unionAll` of a schema an unbound one, as `$select` does, and it takes an object of branches, as `$select` takes an object of fields, so that the key of each branch tags its records without a name of its own.
  A method of a query, such as `query.unionAll(other)`, would have no key to tag its records by, and would give the methods of a query of a table a source that is no table.
- A record of the union is that of its branch with the tag, so the result is a union that the tag discriminates.
- A field that every branch selects with the same type, such as `id` and `createdAt`, is a column of the union, which `where`, `orderBy`, `after`, and `before` read as the columns of a table; types reject any other field there.
  [Union of queries of several tables](union-of-queries-of-several-tables.md) needs the same rule of the columns that several tables share, so the two should share it.
- `after` and `before` give the rows after a cursor, as they do for a query of a table, with the columns of the union as sort keys, so the union needs no helper of cursors of its own.
- It composes as other queries: as a field of `$select`, which needs a query of a union among the nested queries of a selection, as [`$select` as a field of a selection](select-as-a-field-of-a-selection.md) needs a query of `$select`.

## SQL

The union selects the tag, the columns of the union as projections, and the other fields of each branch as a [packed row](../contributing/architecture/sql/nested-rows.md), which the result plan of the branch decodes:

```sql
SELECT kind, id, created_at, data
FROM (
  (SELECT 'message' AS kind, id, created_at, json_build_array(...) AS data
   FROM task_message WHERE task_id = $1 AND id < $2 ORDER BY id DESC LIMIT 50)
  UNION ALL
  (SELECT 'event', id, created_at, json_build_array(...)
   FROM task_event WHERE task_id = $1 AND id < $2 ORDER BY id DESC LIMIT 50)
) AS u
ORDER BY id DESC
LIMIT 50
```

- A packed row holds the text of each scalar, which the type of its field decodes as it decodes a value of a driver row, so the fields of a branch keep their values, such as dates and `bigint`, through JSON, and nested rows nest in it as they do in a packed row.
- Columns of every field of every branch, with `NULL` in the branches that lack them, would need the PostgreSQL type of each field for `NULL` of the right type, which an expression lacks.
- On PostgreSQL 18.4, the planner moves a condition of the outer query into the branches by itself, but neither the order nor the limit: for a page of 50 records of a task of 6,000, it reads all 6,000 rows of the task, evaluates the queries of the author and the actor of each, and sorts them.
  With `ORDER BY` and `LIMIT` in each branch, it merges the branches in their order (Merge Append) and evaluates the queries of only the 51 rows that it reads.
  So lowering should copy the order and the limit into each branch when the union sorts only by its columns, the limit with the offset added to it, since the branch skips no rows.
  The filters of the union must then go into each branch too: PostgreSQL moves no condition into a source with a limit, and a filter after the limit of a branch would leave the page short.
- With an offset, each branch evaluates the fields of the rows that the offset skips, which [a page of a query of a table](../contributing/decisions/nested-rows/pages-from-derived-sources.md) avoids by a derived source.
  Paginating by `after` and `before` avoids an offset.
- Plain `UNION` is not planned: two rows of different branches differ by their tag, so it would only remove the duplicates within each branch, as `distinct` of the branch does, and PostgreSQL rejects it, since `json` of a packed row has no equality operator.

## Open questions

- The tag: a fixed key such as `kind`, an option of `$unionAll`, or a result that nests each record under the key of its branch, such as `{ message: {...} } | { event: {...} }`, which no field can collide with.
  A fixed or chosen key must be rejected in types and at runtime as a field of a branch.
  Whether SQL selects the tag as the key of its branch or as its position.
- A field that every branch selects with types of the same PostgreSQL type but different values in TypeScript, such as a `timestamptz` read as a `Date` in one branch and as a string in another: a column of the union whose values each branch decodes by its own type, which the tag of the row tells, or a field of the branches that is no column, since `after` and `before` must encode a value of one type.
  A field of different PostgreSQL types, such as `integer` and `bigint`, which `UNION` resolves to one, is no column of the union.
  A column of the union is nullable when it is nullable in one branch.
- Which fields can be columns of the union: an expression, but not nested rows, a [fixed field](../contributing/architecture/queries/selection.md), or a field of a query that [`map` or `transform` converts](../contributing/architecture/queries/results.md#converting-results), whose values only code has.
- Which branches the union takes: a query of records `many`, also with `map`; whether a branch can have an order, a limit, an offset, `distinct`, or a row lock, which the copied order and limit of the union would have to keep by a derived source of the branch.
- Whether the query of a union is a class apart from `SelectQuery`, as `RecordQuery` and `TransformedQuery` are, with only `where`, `orderBy`, `after`, `before`, `limit`, `offset`, `take`, and the methods of the result mode, or a `SelectQuery` of a source that is no table, which [unions and common table expressions](unions-and-common-table-expressions.md) need too.
- Whether a union needs `map`, `transform`, the aggregate methods, and `exists`, such as `count()` of the records of the feed, which the consumer does not need.
