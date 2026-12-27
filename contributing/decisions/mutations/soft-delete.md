# Soft delete

The option `softDelete` of `declareTable` names the column that marks the deleted records of a table.
The query chooses the records, and the method tells what to do with them: `includeDeleted` and `onlyDeleted`, standalone functions for `use`, change which records a query reads or changes, `delete` marks them, and `delete({ hard: true })` deletes their rows.

```ts
await db.form.find(id).delete()
await db.form.use(onlyDeleted).find(id).update({ deletedAt: null })
await db.form.use(onlyDeleted).delete({ hard: true })
```

The one exception is `delete` without `hard`, which always leaves out the records that are already deleted, so that a repeated delete keeps the time of the first one.

## Methods of the query

Orchid ORM has the methods `includeDeleted` and `hardDelete` of a query ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/soft-delete.md)).

- Methods need no import and appear in completion, also on the queries of tables without soft delete, where they do nothing or are rejected.
- Standalone functions follow [query methods and standalone functions](../queries/methods-and-functions.md): a bundler drops them from an application without soft delete.
- `hardDelete` is found by its name, whereas `delete({ hard: true })` works on every table, so code shared by several tables needs no branch for soft delete.

## Methods that also choose the records

`restore()` and `purge()` would be shorter than `use(onlyDeleted)` with `update` or `delete`.
Each would add a filter that the call does not show, so `find(id).purge()` would not find a record that is not deleted, and the application would still need `delete({ hard: true })` for one.

## Other values of the column on a repeated delete

`SET deleted_at = coalesce(deleted_at, now())` without the condition would keep the time and count the record as found.
It would also update the row, set the defaults of updates, such as `updatedAt`, and fire triggers for a record that does not change.

## Required relations

A foreign key guarantees a related record, but not that it is not deleted, so a query of a required relation to a table with soft delete gives `null` for a deleted one.

- Rejecting with `RequiredRelationError` would break the queries of fields that select their form, such as `field.form.select("name")`, as soon as an ordinary delete marks one form.
- Including the deleted record would keep the type of the relation, but show deleted records in one place only.
- Declaring the relation without `required` would give the same rows, but the schema check would not check its foreign key.

## Check of the column in types

Types reject a column that is not nullable or has a default of inserts, where the type of the options tells the column.

Without the option, a table with keys takes 306 type instantiations ([benchmark](../../../benchmarks/types/definitions.bench.ts)).

- Checking only the column that the options name takes 322, ~5% more.
  It offers every key in completion and reports an unsuitable column by an error that names the reason.
- Constraining the option to the keys of the suitable columns, as the keys of `primaryKey` are, would offer only those keys in completion, but takes 359, ~17% more, for a mapped type over the columns of every table with options.

## Default scopes of an application

A general option, as `scopes` of Orchid ORM, would cover soft delete and other conditions that a table applies to its queries by default.
It would not tell `delete` what to set, and `includeDeleted` must not remove another condition, such as that of the current tenant, so soft delete keeps an option of its own beside a general one ([backlog](../../../backlog/default-scopes.md)).
