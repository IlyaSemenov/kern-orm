# Soft Delete

To keep the deleted records of a table, such as to let users restore a form, name a column for the time of the deletion in `softDelete`:

```ts
import { declareTable } from "kern-orm"
import * as t from "kern-orm/types"

export const form = declareTable(
  "form",
  {
    id: t.uuid.primaryKey().hasDefault(),
    name: t.text,
    deletedAt: t.timestamptz.nullable(),
  },
  { softDelete: "deletedAt" },
)
```

`delete` then sets the column instead of deleting the rows, and queries leave the deleted records out:

```ts
await db.form.find(formId).delete()

const forms = await db.form.select("id", "name")
// without the deleted form
```

Use a nullable `timestamptz` without a default, both in the declaration and in the database.

To get the time of the deletion, select the column after `delete`, which returns the values of the record after the change:

```ts
const deletedAt = await db.form.find(formId).delete().get("deletedAt")
```

## Reading deleted records

To read only the deleted records, such as to show the trash, pass `onlyDeleted` to `use`; to read them together with the others, pass `includeDeleted`:

```ts
import { includeDeleted, onlyDeleted } from "kern-orm"

const trash = await db.form.use(onlyDeleted).orderBy("deletedAt").select("id", "name")

const form = await db.form.use(includeDeleted).find(formId).select("name", "deletedAt")
```

Both apply only to the records of the query itself.
Its nested queries and conditions on related records still leave the deleted records out, so apply the function to each query that needs it:

```ts
const fields = await db.field.select("id", field => ({
  form: field.form.use(includeDeleted).select("name", "deletedAt"),
}))
```

## Restoring

To restore a record, choose it among the deleted ones and clear the column:

```ts
await db.form.use(onlyDeleted).find(formId).update({ deletedAt: null })
```

The query rejects with `NotFoundError` unless the form is deleted.

## Deleting for good

To delete the rows from the database, pass `{ hard: true }` to `delete`.
It deletes the rows that the query chooses, so choose a record of the trash with `onlyDeleted`:

```ts
await db.form.use(onlyDeleted).find(formId).delete({ hard: true })
```

To delete a record whether it is in the trash or not, choose it with `includeDeleted`:

```ts
await db.form.use(includeDeleted).find(formId).delete({ hard: true })
```

To empty the trash, delete all the deleted records:

```ts
await db.form.use(onlyDeleted).delete({ hard: true })
```

Without `hard`, `delete` marks only the records that are not deleted yet, even after `includeDeleted`, so a record keeps the time of its first deletion.
It sets the [defaults of updates](./tables#defaults-of-updates) too, such as of `updatedAt`.

## Related records

Soft delete of a form changes only its own row: `ON DELETE CASCADE` of a foreign key does not apply, so the fields of the form stay, and `db.field` still finds them.
To leave them out, choose the fields whose form is not deleted:

```ts
const fields = await db.field.where({ form: {} }).select("id", "label")
```

A relation to one record gives `null` when the record is deleted, even if it is a [required relation](./schemas#relations), and its `get` gives `undefined`:

```ts
const fields = await db.field.select("id", field => ({
  form: field.form.select("name"),
}))
// fields: { id: string; form: { name: string } | null }[]
```

To make the query reject instead, call `required` on the relation, such as `field.form.required().select("name")`.

When the join table of a [relation through a table](./schemas#relations-through-a-table) has `softDelete`, its deleted rows relate no records.
`includeDeleted` and `onlyDeleted` do not change that, since they apply to the related records.

A table with `softDelete` that a query [joins](./queries/joins#conditions) gives only the records that are not deleted, unless you join it with `includeDeleted`.

## Saving a deleted record

A deleted record keeps its keys, so an insert of another record with the same key fails on a duplicate key, unless the key [leaves out the deleted records](#reusing-the-keys-of-deleted-records).
`upsert`, and `doSelect`, `merge`, and `update` after `onConflict`, do not return or change a deleted record either: `upsert` and `insert` reject with `NotFoundError`, and `insertMany` skips the record and leaves it out of the result.

To save the record even when it is deleted, call `use(includeDeleted)` first, and clear the column to restore it:

```ts
await db.form.use(includeDeleted).find(formId).upsert({ name, deletedAt: null })
```

## Reusing the keys of deleted records

To let a new record take the key of a deleted one, such as the slug of a deleted form, create a unique index that leaves out the deleted records, and [declare the key with its condition](./tables#keys):

```ts
unique: [{ columns: ["slug"], where: { deletedAt: null } }]
```

Queries by the key then find, save, and conflict with only the record that is not deleted:

```ts
await db.form.findBy({ slug }).upsert({ name })

const form = await db.form.findBy({ slug }).select("id", "name")
```

When only deleted forms have the slug, `upsert` inserts a new form and leaves them unchanged.
This requires that no other unique constraint or index prevents a deleted form and a new form from sharing a slug.

Several deleted forms can have one slug, so `findBy` by such a key, `onConflict` on it, and a relation `one` to it do not work with `includeDeleted` and `onlyDeleted`.
To read the deleted records by the key, filter them with `where`:

```ts
const deletedForms = await db.form.use(onlyDeleted).where({ slug }).select("id", "deletedAt")
```

Restoring a record whose key another record has taken fails on a duplicate key; to handle it, see [Unique violations](./errors#unique-violations).

## SQL text

kern-orm does not add the condition to a table that you name in [SQL text](./queries/sql-tables), so write it there yourself.
