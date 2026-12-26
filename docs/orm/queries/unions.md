# Unions of Queries

To show rows of several tables as one list, such as the latest actions of a user, who created some forms and submitted others, select the fields from each table and pass the queries to `unionAll`:

```ts
import { unionAll } from "kern-orm"

const createdQuery = db.form.where({ authorId: userId }).select("createdAt", form => ({
  formId: form.id,
}))
const submittedQuery = db.submission.where({ userId }).select("createdAt", "formId")

const activity = await unionAll(createdQuery, submittedQuery)
  .orderBy({ createdAt: "desc" }, "formId")
  .limit(20)
// activity: { createdAt: string; formId: string }[]
```

It runs as one SQL statement with `UNION ALL`.
The new query has already selected the fields, and its `where`, `orderBy`, `limit`, and other methods apply to the whole list.
It does not keep the order of the queries that you pass, so call `orderBy` on it.

To decide in code which queries to combine, spread the optional ones after the first:

```ts
const optionalQuery = unionAll(createdQuery, ...(withSubmissions ? [submittedQuery] : []))
```

## Records of different kinds

To show records of different kinds in one list, select what each kind needs, with a field of [`fixed`](./selecting#values-from-code) that tells them apart:

```ts
import { fixed, unionAll } from "kern-orm"

const feedQuery = unionAll(
  db.form.where({ authorId: userId }).select("id", "createdAt", "name", () => ({
    kind: fixed("form"),
  })),
  db.submission.where({ userId }).select("id", "createdAt", submission => ({
    kind: fixed("submission"),
    form: submission.form.select("name"),
  })),
)

const feed = await feedQuery.orderBy({ createdAt: "desc" }, "id").limit(20)
// feed: (
//   | { id: string; createdAt: string; name: string; kind: "form" }
//   | { id: string; createdAt: string; kind: "submission"; form: { name: string } }
// )[]
```

Each record has only the fields of its query, and TypeScript tells the records apart by `kind`:

```ts
const titles = feed.map(item =>
  item.kind === "form" ? `Created ${item.name}` : `Submitted ${item.form.name}`,
)
```

## Common columns

Of the fields of the combined queries, methods such as `where`, `orderBy`, and `groupBy` read only the common columns, such as `id` and `createdAt` of the feed.
A common column is a column, an expression, an aggregate, or `exists` that every query selects under the same key with the same type.
It can be nullable in only some of the queries.

Any other field is only in the records:

- a field that a query does not select, such as `name` of the feed;
- a field of different types;
- [related records](./relations), such as `form`;
- a field of `fixed`, such as `kind`.

Such a field cannot stay selected for [`distinct`](./selecting#distinct-rows), the records of `groupBy`, [`from`](./queries-as-sources), another `unionAll`, and [SQL text](./sql-statements#queries-in-statements), so drop it first:

```ts
import { count } from "kern-orm"

const totals = await feedQuery
  .clearSelect()
  .groupBy("createdAt")
  .select("createdAt", () => ({
    total: count(),
  }))
// totals: { createdAt: string; total: number }[]
```

After `clearSelect`, select the common columns by name.
`select("*")` and `{ ...row }` in a callback throw an error in a query of `unionAll`.

When you add a field to the query of `unionAll`, give it a key that the combined queries do not select.
Otherwise, `orderBy`, `after`, and `before` can throw an error for the key.

To sort or filter by a field that a table lacks, select a constant or `null` for it with [`param`](../types#types-in-queries), which takes the type of the value:

```ts
import { param, unionAll } from "kern-orm"
import * as t from "kern-orm/types"

const activityQuery = unionAll(
  db.form.where({ authorId: userId }).select("createdAt", form => ({
    formId: form.id,
    submissionId: param(t.uuid.nullable(), null),
    action: param(t.text, "created"),
  })),
  db.submission.where({ userId }).select("createdAt", "formId", submission => ({
    submissionId: submission.id,
    action: param(t.text, "submitted"),
  })),
)
// Its records: { createdAt: string; formId: string; submissionId: string | null; action: string }
```

To read columns of different types, convert one of them in its query, such as by an [expression](./expressions) or an [SQL fragment](./sql-fragments).

To read a column of an array type, or of a type with [conversions](../types#deriving-types), define the type once and use it in all the tables:

```ts
import { declareTable } from "kern-orm"
import * as t from "kern-orm/types"

const tagsType = t.array(t.text)

export const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  tags: tagsType,
})

export const submission = declareTable("submission", {
  id: t.uuid.primaryKey(),
  tags: tagsType,
})
```

To call an [operator of your own](../custom-types#operators) on a common column, also define the type with this operator once and use it in all the tables.

PostgreSQL converts the values of a common column to one type.
For example, `0.1` of a `real` column reads as `0.10000000149011612` beside `avg` of such a column, which is `double precision`.

## Related records

Select related records in each query, as in [the feed](#records-of-different-kinds), or for all the rows after `unionAll`, by a [query of another table](./relations#other-queries):

```ts
const activity = await unionAll(createdQuery, submittedQuery)
  .orderBy({ createdAt: "desc" }, "formId")
  .limit(20)
  .select(row => ({
    form: db.form.find(row.formId).select("name"),
  }))
// activity: { createdAt: string; formId: string; form: { name: string } }[]
```

## Repeated rows

`unionAll` keeps equal rows.
To remove them, as `UNION` does, call [`distinct`](./selecting#distinct-rows):

```ts
const formIds = await unionAll(
  createdQuery.clearSelect().select(form => ({
    formId: form.id,
  })),
  submittedQuery.clearSelect().select("formId"),
).distinct()
// formIds: { formId: string }[]
```

To get one row for each form with the time of its last use, [group](./aggregates#grouping) the rows:

```ts
import { max } from "kern-orm"

const forms = await unionAll(createdQuery, submittedQuery)
  .clearSelect()
  .groupBy("formId")
  .select("formId", row => ({
    usedAt: max(row.createdAt),
  }))
  .orderBy({ usedAt: "desc" }, "formId")
// forms: { formId: string; usedAt: string }[]
```

## Pagination

Sort by fields that together tell the rows apart, and get the [rows after](./sorting#rows-after-a-record) the last one of the previous page.
For example, `activityQuery` of [Common columns](#common-columns) also sorts by `submissionId`, since a user can submit a form several times:

```ts
const page = await activityQuery
  .orderBy({ createdAt: "desc" }, "formId", "submissionId")
  .after(lastRow)
  .limit(20)
```

To [keep the values of the sort columns as text](./sorting#keeping-the-values-of-sort-columns), such as for `paginateByCursor`, sort only by fields that are columns of tables or `count` in every query, unlike this `submissionId`.

`limit` and `offset` count the rows of the whole list.

For fast pages, sort and filter the list by numbers, dates, times, `uuid`, and `boolean` values that are columns of tables or constants of `param(type, value)`.
kern-orm can then apply the limit inside each query too, so that PostgreSQL can read only the first rows of a table that has an index in this order.
With a sort key that is text or an expression, `distinct`, a join, or a filter by thousands of values, PostgreSQL may read all the rows of the queries, so put the filters in the queries that you pass.
