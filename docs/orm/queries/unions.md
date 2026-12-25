# Unions of Queries

To show rows of several tables as one list, such as the latest actions of a user, who created some forms and submitted others, select the same fields from each table and pass the queries to `unionAll`:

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

## Fields

Select the same fields in each query, in any order.
Each must be a column, an expression, an aggregate, or `exists`, as for [`from`](./queries-as-sources).

A field must have the same type in every query, but it can be nullable in only some of them.
It cannot be [related records](./relations) or a [value from code](./selecting#values-from-code) of `fixed`.

To combine columns of different types, convert one of them in its query, such as by an [expression](./expressions) or an [SQL fragment](./sql-fragments).

If a table lacks a field, select a constant or `null` for it with [`param`](../types#types-in-queries), which takes the type of the value:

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

Define an array type, or a type with [conversions](../types#deriving-types), once and use it in all the tables:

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

PostgreSQL converts the values of a field to one type.
For example, `0.1` of a `real` column reads as `0.10000000149011612` beside `avg` of such a column, which is `double precision`.

## Related records

Select related records after `unionAll`, by a [query of another table](./relations#other-queries):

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
For example, `activityQuery` of [Fields](#fields) also sorts by `submissionId`, since a user can submit a form several times:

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
