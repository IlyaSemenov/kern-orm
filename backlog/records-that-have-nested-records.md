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
- It can come in a minor version of 1.x.
  In a prototype, a method of the nested query, `orSkip()` as a sketch of the name, made `select` add `EXISTS` of the query to the filters of the parent, also at several levels, and made a relation `one` give its record without `null`.
  - The mark of such a query must be outside `SelectQueryState`, as `FoundKey` is, so a method that changes the state after it drops the mark, and the node must drop it too or reject the method.
  - A parent whose row a required relation guarantees becomes nullable, as after a filter.
    The check of the selection for it in every `select` with a callback took up to 15% more instantiations of a query, so look for a cheaper one.
- The condition applies to the rows of the parent, before `limit`, `offset`, and `count`, and stays when `clearSelect` or another `select` drops the field.
- Decide whether PostgreSQL evaluates the nested query twice, as `EXISTS` and as the field, or once in a `LATERAL` join, and compare them in a benchmark.
- Decide what a nested query with `limit` or an aggregate, which always has a row, does.
