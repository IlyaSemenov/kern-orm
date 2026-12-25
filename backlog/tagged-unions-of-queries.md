# Tagged unions of queries

[`unionAll`](../contributing/architecture/queries/sources.md#unions) of queries of different fields, whose records a fixed field tells apart.

An application shows the discussion of a task as one feed in the order of creation, of the messages of the task, each with its author, and of its events, each with its actor, of two tables whose `id` is a UUIDv7.
A page of the feed, such as the 50 items before a cursor, needs the order, the filter of the cursor, and the limit to apply to the combined rows.

```ts
const messagesQuery = db.taskMessage.where({ taskId }).select("id", "content", message => ({
  kind: fixed("message"),
  author: message.author.select("id", "name"),
}))
const eventsQuery = db.taskEvent.where({ taskId }).select("id", "type", event => ({
  kind: fixed("event"),
  actor: event.actor.select("id", "name"),
}))

const feed = await unionAll(messagesQuery, eventsQuery)
  .orderBy({ id: "desc" })
  .after({ id: lastId })
  .limit(50)
// feed: (
//   | { id: string; content: string; kind: "message"; author: { id: string; name: string } }
//   | { id: string; type: TaskEventType; kind: "event"; actor: { id: string; name: string } }
// )[]
```

## Fields of the record alone

- A field that every query selects as a value of one type stays a column of the union.
  Any other field, one that differs between the queries or that a query lacks, nested rows, and a fixed field, is only in the result: `where`, `orderBy`, `groupBy`, `distinctOn`, `after`, `before`, `distinct`, `from`, a join, SQL text, and an outer `unionAll` reject it.
- Types take a field that every query selects as a value of SQL for a column also when the conversions differ, such as of an integer and one that encodes tenths, which only the runtime tells.
  So reading such a field in a callback throws an error that names it, and so does `select("*")`.
- `groupBy` rejects a final selection that holds such a field, since a group can hold rows of several queries.

## SQL and decoding

- Each query stays as it is, since its rows can depend on its fields, such as with `distinct` or an aggregate.
  The member of the union over it selects every field of the union, in one order:
  - a scalar of the record alone as its text, as [packed rows](../contributing/architecture/sql/nested-rows.md) hold it, so that PostgreSQL converts no value of it;
  - nested rows as JSON, or as text beside a scalar of another query;
  - `NULL` of `text` or `json` for a field that the query lacks or has as a fixed one.
- When a selected field is of the record alone, the statement also selects the position of the query as the last value of a row, by which the result plan decodes the fields: each has a type, nested rows, a fixed value, or none in the records of a query.
  Decoding rejects a row without the position or with one that no query has.
