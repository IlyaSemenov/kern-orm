# Queries as Sources

To filter, sort, group, or join the rows that a query gives, pass the query to `from`.
For example, count the users who submitted each form more than once:

```ts
import { count, from } from "kern-orm"

const totalsQuery = db.submission.groupBy("formId", "userId").select("formId", "userId", () => ({
  submissions: count(),
}))

const repeated = await from(totalsQuery)
  .where(total => total.submissions.gt(1))
  .groupBy("formId")
  .select("formId", () => ({
    users: count(),
  }))
// repeated: { formId: string; users: number }[]
```

`from(totalsQuery)` starts a new query, whose columns are the fields that `totalsQuery` selects.
It runs as one SQL statement with `totalsQuery` as a subquery in `FROM`.

Select the fields of the query that you pass, such as by `select("*")` for all the columns that its table has in the database.
Each must be a column, an expression, an aggregate, or `exists`.
For a value of a related record, add `expr()`, such as `submission.form.get("name").expr()`.
[Related records](./relations) and [values from code](./selecting#values-from-code) cannot be columns: select them in the query over the rows instead.

The new query has every method that reads rows, but no relations of the table, and it cannot find a record by a key or change records.
Neither it nor the query that you pass can [lock rows](../locks).
To load related records for its rows, nest a [query of another table](./relations#other-queries):

```ts
const forms = await from(totalsQuery)
  .where({ userId })
  .select("submissions", total => ({
    form: db.form.find(total.formId).select("id", "name"),
  }))
```

To read the rows of several queries as one list, pass them to [`unionAll`](./unions), and to read the rows of one query in several places of a statement, use [`cte`](./common-table-expressions).

## Rows chosen first

To sort the rows that a limit or `distinctOn` chose in another order, pass the query that chooses them to `from`.
For example, list the latest submission of each user, newest first:

```ts
const latestQuery = db.submission
  .distinctOn("userId")
  .orderBy("userId", { createdAt: "desc" })
  .select("id", "userId", "createdAt")

const submissions = await from(latestQuery)
  .orderBy({ createdAt: "desc" }, "id")
  .limit(20)
  .select("*")
```

The new query does not keep the order of the query passed to `from`, so call `orderBy` on it too.

When the query passed to `from` gets [one row](./selecting#one-row), such as by `take` or `find`, and there is none, the new query has no rows instead of rejecting.

## Joining the rows of a query

[`join` and `leftJoin`](./joins) also take the rows of a query, such as the totals of each form:

```ts
import { coalesce, count, from } from "kern-orm"

const totalsQuery = db.submission.groupBy("formId").select("formId", () => ({
  submissions: count(),
}))

const forms = await db.form
  .leftJoin({ total: from(totalsQuery) }, form => form.$joined.total.formId.eq(form.id))
  .select("id", "name", form => ({
    submissions: coalesce(form.$joined.total.submissions, 0),
  }))
// forms: { id: string; name: string; submissions: number }[]
```

To join only some records of a table, put the conditions in the second argument of the join, or select the fields that you need and pass the query to `from`:

```ts
const publishedQuery = db.form.where({ published: true }).select("id", "name")

const submissions = await db.submission
  .join({ form: from(publishedQuery) }, submission =>
    submission.$joined.form.id.eq(submission.formId),
  )
  .select("id", submission => ({
    formName: submission.$joined.form.name,
  }))
```

To use the columns of the other table in the query, such as to join the latest submissions of each form, pass [a callback](./joins#a-query-for-each-row).

## Pages by any value

[`after` and `before`](./sorting#rows-after-a-record) cannot compare an aggregate or a query, such as a value of related records.
To get pages in such an order, select the value and pass the query to `from`, where it is a column:

```ts
const totalsQuery = db.submission.groupBy("formId").select("formId", () => ({
  submissions: count(),
}))

// The forms with the most submissions first
const page = await from(totalsQuery)
  .orderBy({ submissions: "desc" }, "formId")
  .after({ submissions: lastTotal.submissions, formId: lastTotal.formId })
  .limit(20)
  .select("*")
```

Such an order can be slow in a large list: PostgreSQL may compute the value for many more rows than the page has, unless it can read them in this order from an index.

[`withSortKeyText`](./sorting#keeping-the-values-of-sort-columns) and [cursor pagination](../extensions/pagination#joins-and-groups) can sort only by columns of tables and by `count`.
