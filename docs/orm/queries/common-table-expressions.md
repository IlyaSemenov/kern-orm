# Common Table Expressions

To read the rows of a query in several places of one statement, pass the query to `cte`, and pass its result to `from` or to a [join](#joining-the-rows) in each place.
For example, among the forms that have submissions, get those with the most, including ties:

```ts
import { count, cte, from } from "kern-orm"

const totals = cte(
  db.submission.groupBy("formId").select("formId", () => ({
    submissions: count(),
  })),
)

const top = await from(totals)
  .where(total => total.submissions.eq(from(totals).max("submissions")))
  .select("formId", "submissions")
// top: { formId: string; submissions: number }[]
```

It runs as one SQL statement that defines the rows once, in `WITH`:

```sql
WITH "submission_cte" AS (
  SELECT ... FROM "submission" ... GROUP BY 1
)
SELECT ... FROM "submission_cte" ...
WHERE ... = (SELECT max(...) FROM "submission_cte" ...)
```

Select the fields of the query as for [`from`](./queries-as-sources); `from(totals)` has the same columns and methods as `from(query)`.
To read the rows in one place, you can usually pass the query to `from` without `cte`.

You can also read the rows in nested queries and in conditions, also of an [update or a delete](./mutations):

```ts
await db.form
  .where(form => form.id.in(from(totals).where({ submissions: 1 }).pluck("formId")))
  .update({ archived: true })
```

## Joining the rows

[`join` and `leftJoin`](./joins) take the result of `cte` itself, without `from`:

```ts
const forms = await db.form
  .join({ totals }, form => form.$joined.totals.formId.eq(form.id))
  .where(form => form.$joined.totals.submissions.eq(from(totals).max("submissions")))
  .select("id", "name", form => ({
    submissions: form.$joined.totals.submissions,
  }))
// forms: { id: string; name: string; submissions: number }[]
```

## Several common table expressions

Call `cte` for each query of `WITH`.
A later one can read the rows of those before it, and a function can return several of them:

```ts
function selectFormStats(userId: string) {
  const forms = cte(db.form.where({ authorId: userId }).select("id", "name"))
  const totals = cte(
    db.submission
      .where(submission => submission.formId.in(from(forms).pluck("id")))
      .groupBy("formId")
      .select("formId", () => ({
        submissions: count(),
      })),
  )
  return { forms, totals }
}

const { forms, totals } = selectFormStats(userId)

const stats = await from(forms)
  .leftJoin({ totals }, form => form.$joined.totals.formId.eq(form.id))
  .select("name", form => ({
    submissions: coalesce(form.$joined.totals.submissions, 0),
    most: from(totals).max("submissions"),
  }))
// stats: { name: string; submissions: number; most: number | null }[]
```

The statement defines both:

```sql
WITH
  "form_cte" AS (
    SELECT ... FROM "form" ...
  ),
  "submission_cte" AS (
    SELECT ... FROM "submission" ...
    WHERE ... IN (SELECT ... FROM "form_cte" ...)
    GROUP BY 1
  )
SELECT ... FROM "form_cte" ...
LEFT JOIN "submission_cte" ...
```

You do not need to list them: a statement defines all the rows that it reads.
So a function can return a query without exposing the rows that it reads:

```ts
function selectPopularForms(userId: string) {
  const { forms, totals } = selectFormStats(userId)
  const popularQuery = from(totals).where(total => total.submissions.gt(100))
  return from(forms).where(form => form.id.in(popularQuery.pluck("formId")))
}

const names = await selectPopularForms(userId).orderBy("name").pluck("name")
// names: string[]
```

The query that you pass to `cte` cannot use the columns of a query around it, such as those that the callback of `select` receives.
Pass such a query to `from` instead.

## When the rows are computed

PostgreSQL usually computes the rows once when several places read them.
When only one place reads them, PostgreSQL usually makes their query a part of the query over them, as for `from`.

To let PostgreSQL plan the query of the rows on its own, without the conditions and the limit of the query over them, pass `materialized: true`.
For example, get the latest 20 forms that match a search, where the limit does not change how PostgreSQL searches:

```ts
const found = cte(
  db.form.where(form => sql`${form.search} @@ ${words}::tsquery`).select("id", "name", "createdAt"),
  { materialized: true },
)

const forms = await from(found).orderBy({ createdAt: "desc" }, "id").limit(20).select("id", "name")
```

With `materialized: false`, PostgreSQL can make the query a part of the query in each place, such as to read only the rows that match the conditions there from an index.
