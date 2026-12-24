# Read-only tables

`declareTable` with `readOnly: true` for a table that the application must not change, such as one that another application owns:

```ts
export const user = declareTable(
  "auth_user",
  {
    id: t.integer.primaryKey(),
    email: t.varchar,
  },
  { readOnly: true },
)
```

Types and the runtime reject its inserts, updates, and deletes, as those of a view.
Unlike a view, it keeps its keys, so `find`, `findBy`, and relations `one` targeting it work.

- `findSchemaMismatches` leaves out the mismatches with `affectsReads: false` of such a table, so that a test needs no filter.
- Decide whether `hasDefault` and `defaultOnUpdate` are rejected in its columns, since no insert or update uses them.
- Decide how a table stays writable in tests, which insert the records that the application reads.
- Check what a property of the table that tells whether it is read-only costs in the [type benchmarks](../benchmarks/types/), since every mutation method reads it.

In other projects:

- Orchid ORM has it as `readOnly: true` of a table, which rejects its mutations, also the nested ones through relations ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/define-tables.md#readonly-tables), [tests](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/orm/src/orm-table/read-only.test.ts)).
- Kysely has the type `ReadonlyKysely` of an instance, which rejects changes of every table ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/readonly/readonly-kysely.ts#L28-L61)), and `ColumnType<T, never, never>`, which rejects the values of a column in inserts and updates ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/util/column-type.ts#L22-L29)), but not deletes of the table.
- Drizzle ORM lacks it: `insert`, `update`, and `delete` take any `PgTable` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/async/db.ts#L172-L234)).
- Prisma ORM lacks it: every model has queries that change its records, and only the model of a view lacks them ([docs](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/models#queries-crud), [docs](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/views), [issue](https://github.com/prisma/orm/issues/15383)).
