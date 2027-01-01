# Joins

To combine the columns of two tables in the rows of one list, such as to list submissions sorted by the name of their form, call `join` with the other table and the condition that its rows match:

```ts
const submissions = await db.submission
  .join({ form: db.form }, submission => submission.$joined.form.id.eq(submission.formId))
  .orderBy(submission => [submission.$joined.form.name, submission.id])
  .select("id", submission => ({
    formName: submission.$joined.form.name,
  }))
// submissions: { id: string; formName: string }[]
```

The key of the object, `form`, names the joined table: the callback of the condition, and those of the later methods that receive the columns of the query, such as `where`, `orderBy`, `select`, and `groupBy`, receive its columns as `$joined.form`.
Column keys, such as in `select("id")`, name the columns of the table that the query starts from, and the objects of `where` and `having`, such as `{ userId }`, its columns and [relations](./filtering#related-records).
So to filter by the joined table, use the callback, also when a relation has the same name:

```ts
await db.submission
  .join({ form: db.form }, submission => submission.$joined.form.id.eq(submission.formId))
  .where(submission => submission.$joined.form.published)
  .select("id")
```

`where({ form: { published: true } })` would check the form of the relation `form` instead of the joined one.

Pass a table of the same `Db`, without conditions or other clauses, and put the conditions of the joined rows in the second argument.
To join the rows of a query, such as the totals of groups, [pass the query to `from`](./queries-as-sources#joining-the-rows-of-a-query) first, or join a result of [`cte`](./common-table-expressions#joining-the-rows).
In a query that starts from a schema, join a table of the schema too, as for [queries without a Db](./composing#queries-without-a-db).

## Relations or joins

To load related records, filter by them, or sort by them, use a [relation](./relations): its records are nested in the rows of the query, each row comes once, and the condition is written once in the schema.

Join a table when a row of the result is a pair of rows, or when a condition or a group needs the columns of both, such as to:

- get a flat list, such as the rows of an export;
- compare the columns of the two tables in `where`;
- group rows by a column of the other table;
- match rows by a condition that is not the equality of keys, such as a range of dates.

For example, count the submissions of each form that has any, and show its name; grouping by the ID too keeps forms of the same name apart:

```ts
import { count } from "kern-orm"

const totals = await db.submission
  .join({ form: db.form }, submission => submission.$joined.form.id.eq(submission.formId))
  .groupBy(submission => [submission.$joined.form.id, submission.$joined.form.name])
  .select(submission => ({
    formName: submission.$joined.form.name,
    submissionCount: count(),
  }))
// totals: { formName: string; submissionCount: number }[]
```

## Rows without a match

`join` leaves out the rows without a match.
To keep them, such as to list all forms with their submissions, including the forms that nobody submitted, call `leftJoin`:

```ts
const rows = await db.form
  .leftJoin({ submission: db.submission }, form => form.$joined.submission.formId.eq(form.id))
  .select("name", form => ({
    submissionId: form.$joined.submission.id,
  }))
// rows: { name: string; submissionId: string | null }[]
```

Without a match, every column that the joined table has in the database is `null`, or the value that its type [reads `NULL` as](../types#values-that-stand-for-null).

A [computed column](../tables#computed-columns) of the joined table is computed from these `NULL` values, so it can have a value without a match, such as the fallback of `coalesce` or the `0` of a count of other records.
To tell whether there is a match, test a column of the table that is never `NULL`, such as `form.$joined.submission.id.isNotNull()`.

A condition in the second argument chooses the matches and keeps the rows without one, while `where` after `leftJoin` chooses the rows of the result.
So to list all forms with only their submissions of this year, put the date in the second argument:

```ts
import { and } from "kern-orm"

const rows = await db.form
  .leftJoin({ submission: db.submission }, form =>
    and(
      form.$joined.submission.formId.eq(form.id),
      form.$joined.submission.createdAt.gte(startOfYear),
    ),
  )
  .select("name", form => ({
    submissionId: form.$joined.submission.id,
  }))
```

With this date in `where`, the forms without a submission this year would be left out.

## Conditions

The second argument is a Boolean expression, a query of one Boolean value, such as of `exists`, or a callback that returns either.
To match several columns by their values, pass the joined table to [`matches`](./filtering#combining-conditions):

```ts
import { matches } from "kern-orm"

const formLabels = await db.form
  .join({ field: db.field }, form => matches(form.$joined.field, { formId: form.id, position: 1 }))
  .select("name", form => ({
    label: form.$joined.field.label,
  }))
// formLabels: { name: string; label: string }[]
```

A joined table with [soft delete](../soft-delete) gives only the records that are not deleted, so `leftJoin` keeps a row whose only match is deleted.
To match the deleted records too, join `db.submission.use(includeDeleted)`.

## Several joins

Call `join` and `leftJoin` once for each table; a condition can use the tables joined before it:

```ts
const answers = await db.answer
  .join({ field: db.field }, answer => answer.$joined.field.id.eq(answer.fieldId))
  .join({ form: db.form }, answer => answer.$joined.form.id.eq(answer.$joined.field.formId))
  .select("value", answer => ({
    label: answer.$joined.field.label,
    formName: answer.$joined.form.name,
  }))
// answers: { value: string; label: string; formName: string }[]
```

To join one table several times, or a table to itself, give each a name of its own, such as to pair each field with the next one of its form, where the positions of a form are unique and have no gaps:

```ts
const pairs = await db.field
  .leftJoin({ next: db.field }, field =>
    and(
      field.$joined.next.formId.eq(field.formId),
      field.$joined.next.position.eq(field.position.add(1)),
    ),
  )
  .select("label", field => ({
    nextLabel: field.$joined.next.label,
  }))
// pairs: { label: string; nextLabel: string | null }[]
```

## A query for each row

To join only some of the matching rows, such as the three latest submissions of each form, pass a callback that returns the object, with a query wrapped in [`from`](./queries-as-sources) under its name:

```ts
import { from } from "kern-orm"

const rows = await db.form
  .leftJoin(form => ({
    latest: from(
      form.submissions
        .orderBy({ createdAt: "desc", id: "desc" })
        .limit(3)
        .select("id", "createdAt"),
    ),
  }))
  .select("name", form => ({
    submissionId: form.$joined.latest.id,
    submittedAt: form.$joined.latest.createdAt,
  }))
// rows: { name: string; submissionId: string | null; submittedAt: string | null }[]
```

The callback receives the columns and the [relations](./relations) of the form, and the tables joined before as `$joined`, as with `LATERAL` in SQL.

Match the submissions to the form inside the callback, as the relation does here.
The second argument is optional, and its condition applies after the limit.
So `db.submission` in place of `form.submissions`, matched to the form there, would give only the three latest submissions of all forms.

To get the submissions nested in their form instead, select the relation.

## Repeated rows

A row with several matches comes once with each of them, and the [aggregates](./aggregates) read every such row, so `count` counts it as many times.
`find` and `findBy` take the first of them, so sort the query when it matters which match they give.

To get each record once, such as the forms that have a matching field, filter by the [related records](./filtering#related-records) or by `exists` of a query instead of joining, or call [`distinct`](./selecting#distinct-rows) and select only the key and other columns of the record, which are the same in every repetition:

```ts
const forms = await db.form
  .join({ field: db.field }, form => form.$joined.field.formId.eq(form.id))
  .where(form => form.$joined.field.label.ilike("%email%"))
  .select("id", "name")
  .distinct()
// forms: { id: string; name: string }[]
```

## Pagination

`limit` and `offset` count the rows of the result rather than the records of the table, also when you call them before `join`.
To load a page of forms, each with all its fields, select the [relation](./relations) instead.

For [numbered pages](./sorting#pagination), end the order with a key of each table whose rows tell the rows of the result apart:

```ts
const page = await db.form
  .join({ field: db.field }, form => form.$joined.field.formId.eq(form.id))
  .orderBy(form => [form.name, form.id, form.$joined.field.id])
  .limit(20)
  .offset(40)
  .select("name", form => ({
    label: form.$joined.field.label,
  }))
```

For [`after` and `before`](./sorting#rows-after-a-record), end the order in the same way, and select the columns of the joined tables that you sort by.
In a list of fields, each with its form, the key of the field is enough:

```ts
const page = await db.field
  .join({ form: db.form }, field => field.$joined.form.id.eq(field.formId))
  .select("id", "label", field => ({
    formName: field.$joined.form.name,
  }))
  .orderBy("formName", "id")
  .after(lastField)
  .limit(20)
```

## Limitations

A query of one row, such as of `take` or `find`, cannot join a table: call `join` before them.

An update or a delete cannot change the rows of a query with joins; choose them by [related records](./filtering#related-records) or [values of other queries](./filtering#values-of-other-queries).

For the other kinds of joins, such as `FULL JOIN`, write a [SQL statement](./sql-statements).
