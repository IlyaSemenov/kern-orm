# `undefined` in an object condition rejected at runtime

The columns of an object condition are optional properties, so types accept `undefined` as a value unless the application sets `exactOptionalPropertyTypes`, and `where` rejects it when it is called:

```ts
db.form.where({ id: params.id }) // params.id: string | undefined
// TypeError: A condition got undefined for column "id" of table "form"; pass null to match null, or omit the column to match any value
```

The design gives up an error in the editor of an application without `exactOptionalPropertyTypes`.

- Checking the object that a call passes by its own keys, as `matches` does, would reject a required property that can be `undefined` without the option, but needs a type parameter of the filter, which [`where` avoids](where-filter-type.md).
- Omitting a column of `undefined`, as `update` and Orchid ORM do ([comparison](../../comparison/expressions.md#undefined-in-an-object-of-column-values)), would shorten optional filters, such as `where({ status: query.status })`, but a value missing by mistake would match more records:
  - A select returns them, such as the invoices of every tenant for `db.invoice.where({ tenantId: session.tenantId })`.
  - An update and a delete reject a filter that ends up empty, but not one that keeps another column, such as `db.field.where({ formId, id: params.id }).delete()`, which would delete every field of the form.
