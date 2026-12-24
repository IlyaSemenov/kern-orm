# Names of sort keys

A key in `orderBy` names a column of the table, or the selected field under it when the table has no such column.

```ts
const forms = db.form.select("id", form => ({
  name: form.name.lower(),
  fieldCount: form.fields.count(),
}))

forms.orderBy({ fieldCount: "desc" }) // the field
forms.orderBy("name") // the column
forms.orderBy((form, selected) => selected.name) // the field
```

- A selected field first, as an output column of `ORDER BY` in SQL, would make `orderBy("name")` depend on whether it is called before or after `select`, and an added selection could change the order of a list.
- Columns alone, as in [`groupBy`](../aggregates/group-keys-name-columns.md), would need the callback for a field with a key of its own, such as an aggregate or a column of a joined table, which lists often sort by.

A column added to the table under the key of a selected field takes the key over from the field.
