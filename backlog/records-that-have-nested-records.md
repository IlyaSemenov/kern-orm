# Selecting records that have nested records

Leave out the records whose nested query gives nothing, such as the forms without a visible field, without writing the condition of the nested query twice:

```ts
const visible = defineHelper(db.field, field => field.where({ archivedAt: null }))

const forms = await db.form
  .where(form => form.fields.use(visible).exists())
  .select("id", form => ({
    fields: form.fields.use(visible).select("id", "label"),
  }))
```

With several levels, such as groups without a section that has an available form, each level repeats the conditions of all the levels below it.
`require()` of a nested query of Orchid ORM leaves out such records at every level.

- It needs a name other than `required`, which rejects the query without the record.
- The condition applies to the rows of the parent, before `limit`, `offset`, and `count`, and stays when `clearSelect` or another `select` drops the field.
- Decide whether PostgreSQL evaluates the nested query twice, as `EXISTS` and as the field, or once in a `LATERAL` join, and compare them in a benchmark.
- Decide what a nested query with `limit` or an aggregate, which always has a row, does.
