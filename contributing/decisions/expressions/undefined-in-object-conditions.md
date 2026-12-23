# `undefined` in an object condition

`where` throws for a column of `undefined` in an object condition, and `whereDefined` leaves it out:

```ts
db.invoice.where({ tenantId }).whereDefined({ status, customerId })
```

A column of `undefined` and an omitted one can mean the same filter; the error of `where` is there to catch a value missing by mistake.
A search without a `status` should not filter by it, but a missing `tenantId` should not return the invoices of every tenant, so the call tells which values may be `undefined`.

- `where` leaving out `undefined`, as `update` and Orchid ORM do ([comparison](../../comparison/expressions.md#undefined-in-an-object-of-column-values)), needs no second method, but also leaves out a required value:
  - A select returns more records, such as the invoices of every tenant for `db.invoice.where({ tenantId: session.tenantId })`.
  - An update and a delete reject a filter that ends up empty, but not one that keeps another column, such as `db.field.where({ formId, id: params.id }).delete()`, which would delete every field of the form.

  The error is no complete protection: a caller that builds an object without the column gets the same records.

- An option of the `Db` would hide from a call how it treats `undefined`, and helpers shared by several Dbs could rely on neither.
- A function, such as in `where(omitUndefined(params))`, would also work in `and`, `or`, and `not`, but is longer in the common case, and would turn an alternative of `or` without values into `TRUE`, which matches every record.

## Check by types

Types accept `undefined` in `where` unless the application sets `exactOptionalPropertyTypes`, since the columns of an object condition are optional properties.
With the option, they reject it in an object passed to `where`, in the objects of relations, `and`, `or`, and `not`, and in the result of a callback.

- Alternative: a check of the object by its own keys, as `matches` does, which needs no option.
  It would reject a required property that can be `undefined` and still take an object whose properties are optional:

  ```ts
  db.form.where({ id: params.id }) // params.id: string | undefined, a type error
  db.form.where(filter) // filter: { id?: string }
  ```

  - It needs a type parameter of the filter, which [loses the columns of the conditions of `or` and `and`](where-filter-type.md).
    No form that keeps them is known: with TypeScript 7.1, an intersection of the filter with the parameter, a union with it, and mapped types that infer it all reject `where(or({ status: "live" }, { status: "draft" }))`.
  - Objects in `and`, `or`, and `not` have no table to check against until `where`, so it would leave them out.
  - It would reject code that works, whose value is never `undefined` at runtime although its type includes it.

Revisit the choice when a form of the check keeps the columns of `or` and `and`.
