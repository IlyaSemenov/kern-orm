# Related Records

To load the related records of each row, such as the fields of each form, select the [relation](../schemas#relations) in the callback of `select`:

```ts
const forms = await db.form.select("id", form => ({
  fields: form.fields.select("id", "label"),
}))
// forms: { id: string; fields: { id: string; label: string }[] }[]
```

The query runs as one SQL statement, and a form without fields gets an empty array.

The callback receives the relations of the table beside its columns.
A relation gives a query of the related records of the row, which you refine like any query:

```ts
const forms = await db.form.select("id", form => ({
  nameLabels: form.fields.where(field => field.label.ilike("%name%")).pluck("label"),
}))
// forms: { id: string; nameLabels: string[] }[]
```

To apply a condition in every query, such as to leave out archived fields, [declare a relation with it](../schemas#relations-with-a-condition).

The query of a relation has the relations of its own table, so related records nest at any depth, such as the answers to each field:

```ts
const forms = await db.form.select("id", form => ({
  fields: form.fields.select("label", field => ({
    answers: field.answers.pluck("value"),
  })),
}))
// forms: { id: string; fields: { label: string; answers: string[] }[] }[]
```

## One related record

To load the related record of a relation declared with `one`, such as the form of each field, select the relation; it gives the record instead of an array:

```ts
const fields = await db.field.select("id", field => ({
  form: field.form.select("id", "name"),
}))
// fields: { id: string; form: { id: string; name: string } }[]
```

Without the related record, a [required relation](../schemas#relations) makes the query reject with `RequiredRelationError`, and a relation that is not required gives `null`.
A relation to a table with [soft delete](../soft-delete#related-records) gives `null` too, even a required one, since the record may be deleted.
Add `optional` to get `undefined` instead, or `nullable` to get `null` from a required relation.

To get the related record only when it matches a filter, such as the form of each field only when it is published, call `where` on the relation; a required relation then gives `null` without a matching record:

```ts
const fields = await db.field.select("id", field => ({
  publishedForm: field.form.where({ published: true }).select("name"),
}))
// fields: { id: string; publishedForm: { name: string } | null }[]
```

Add `required` to make such a query reject without a matching record instead.

`get` gives a value of the related record, such as `field.form.get("name")`.
Without the record, it gives `undefined` when the relation is not required, has a filter, or is to a table with [soft delete](../soft-delete#related-records).
For any other required relation it rejects, unless you add `optional`, as for [one value](./selecting#one-value).

To get one record of a relation declared with `many`, such as the email field of each form, call `take` on its query; when the record may be missing, add `nullable` to get `null` instead, or `optional` to get `undefined`, as for [one row](./selecting#one-row):

```ts
const forms = await db.form.select("id", form => ({
  emailField: form.fields.where({ label: "Email" }).select("id").take().nullable(),
}))
// forms: { id: string; emailField: { id: string } | null }[]
```

## Records related through a table

To load records related through a join table, such as the users who edit each form, select the [relation that goes through it](../schemas#relations-through-a-table):

```ts
const forms = await db.form.select("id", form => ({
  editors: form.editors.orderBy("email").select("id", "email"),
  editorCount: form.editors.count(),
}))
// forms: { id: string; editors: { id: string; email: string }[]; editorCount: number }[]
```

You can also [filter](./filtering#related-records) the forms by their editors:

```ts
const forms = await db.form.where({ editors: { email: "ada@example.com" } }).select("id")
```

A record comes once for each row of the table that relates it, and the aggregates count it as many times.
With a unique key of both sides in the join table, such as the form and the user, each record comes once.
Otherwise, such as for the users who submitted each form, select the key of the record and call [`distinct`](./selecting#distinct-rows) to get each record once:

```ts
const forms = await db.form.select("id", form => ({
  respondents: form.respondents.select("id", "email").distinct(),
  respondentCount: form.respondents.pluck("id").distinct().count(),
}))
// forms: { id: string; respondents: { id: string; email: string }[]; respondentCount: number }[]
```

The other fields must have the same values in every repetition, as the columns of the record do: `distinct` keeps the rows that differ in a selected [column of the join table](#columns-of-the-join-table).

Do the same to load the records page by page with [`after`](./sorting#rows-after-a-record), in an order that ends with the key: `after` skips every row of the last record, so a page that ends between the repeated rows of a record would lose the rest of them.

### Columns of the join table

To read the columns of the join table, such as `addedAt` that tells when each user became an editor, use `$through` in the callbacks of the relation.
You can filter and sort by them as well as select them:

```ts
const forms = await db.form.select("id", form => ({
  editors: form.editors
    .where(user => user.$through.role.eq("owner"))
    .orderBy(user => user.$through.addedAt)
    .select("id", "email", user => ({
      addedAt: user.$through.addedAt,
    })),
}))
// forms: { id: string; editors: { id: string; email: string; addedAt: string }[] }[]
```

Aggregates and [groups](./aggregates#grouping) take them too, such as `form.editors.max(user => user.$through.addedAt)`.

`$through` exposes the columns of the join table but not its relations.
For [`after` and `before`](./sorting#rows-after-a-record), select the columns of the join table that you sort by.

To page through individual rows of the join table, query it directly and end the sort order with a unique key.
Relate it to the user with `one` to select the user of each row:

```ts
const editorships = await db.formEditor
  .where({ formId })
  .orderBy("addedAt", "userId")
  .after(lastEditorship)
  .limit(20)
  .select("addedAt", "userId", editorship => ({
    user: editorship.user.select("email"),
  }))
```

### Adding and removing related records

To add or remove a related record, insert or delete a row of the join table, such as with `db.formEditor.insert({ formId, userId, role: "editor" })`.

## Sorting and pagination

To load related records in order, such as the fields of each form by position, call [`orderBy`](./sorting) on the relation; `limit` and `offset` then apply to the records of each row:

```ts
const forms = await db.form.select("id", form => ({
  fields: form.fields.orderBy("position").select("id", "label"),
  firstLabels: form.fields.orderBy("position").limit(3).pluck("label"),
}))
// forms: { id: string; fields: { id: string; label: string }[]; firstLabels: string[] }[]
```

Each form gets all its fields in order and the labels of its first three fields.

To sort the rows by their related records, such as forms by the number of their fields, see [Sorting](./sorting#related-records).
To load the next or the previous record of each row, see [Rows after a record](./sorting#rows-after-a-record).

## Aggregates of related records

To get the number of the related records of each row, such as the number of fields of each form, or [another aggregate](./aggregates#aggregates) of them, select it on the relation:

```ts
const forms = await db.form.select("id", form => ({
  fieldCount: form.fields.count(),
  lastPosition: form.fields.max("position"),
}))
// forms: { id: string; fieldCount: number; lastPosition: number | null }[]
```

To get a value instead of `null` for a row without related records, pass it to [`coalesce`](./aggregates#aggregates), such as `form.fields.max("position").coalesce(0)`; it also takes an expression, such as a column of the row.

To select the result of an operator on such a value, such as whether each form has more than 3 fields, call [`expr`](./expressions#values-of-other-queries) on the query and the operator on its result:

```ts
const forms = await db.form.select("id", form => ({
  hasManyFields: form.fields.count().expr().gt(3),
}))
// forms: { id: string; hasManyFields: boolean }[]
```

## Whether related records exist

To tell whether each row has related records, such as whether each form has fields, select [`exists`](./selecting#whether-rows-exist) of the relation:

```ts
const forms = await db.form.select("id", form => ({
  hasFields: form.fields.exists(),
  hasEmail: form.fields.where({ label: "Email" }).exists(),
}))
// forms: { id: string; hasFields: boolean; hasEmail: boolean }[]
```

To load only the rows that have related records, pass `exists` to `where`, as [Filtering](./filtering#related-records) describes.

## Values of related records

To get a value from the related records of each row instead of selecting it as a field, return a query of one value from the callback of `pluck`, `get`, or an [aggregate](./aggregates#aggregates):

```ts
const fieldCounts = await db.form.orderBy("name").pluck(form => form.fields.count())
// fieldCounts: number[]

const formName = await db.field.find(fieldId).get(field => field.form.get("name"))
// formName: string

const largestFieldCount = await db.form.max(form => form.fields.count())
// largestFieldCount: number | null
```

Without its row, such a query gives `NULL`, which reads as `null`, or as the value that its type [reads `NULL` as](../types#values-that-stand-for-null), while a field of `select` keeps [how the query handles a missing row](./selecting#one-value).

## Other queries

A field can also hold the rows of another query, such as the submissions of each form when the schema relates only a submission to its form:

```ts
const forms = await db.form.select("id", form => ({
  submissions: db.submission.where(submission => submission.formId.eq(form.id)).select("id"),
}))
// forms: { id: string; submissions: { id: string }[] }[]
```

Start such a query from the same `Db` as the query that selects it.

To get the columns of another table in the rows themselves rather than nested, such as for a flat list, [join the table](./joins).
