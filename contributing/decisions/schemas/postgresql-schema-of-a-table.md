# PostgreSQL schema of a table

One statement can use tables of several PostgreSQL schemas, such as the tables of an application and those that a billing service keeps in `billing`.
The declaration of a table, a view, or a sequence names a schema other than that of the `Db`:

```ts
export const invoice = declareTable(
  "invoice",
  {
    id: t.uuid.primaryKey(),
    userId: t.uuid,
  },
  { schemaName: "billing" },
)

const db = bindSchema(defineSchema({ user, invoice }), database, { schemaName: "app" })
```

A table in the schema of its `Db` needs no option, so the same declaration still serves the schema of each tenant.
A table that exists in two schemas of one `Db` needs a declaration for each, since a query tells tables by the identity of their declarations.

## Queries over tables of several Dbs

A statement could take tables of another `Db`, each in the PostgreSQL schema of its own `Db`, so tables bound apart would need no other declaration.
But the error of a query bound to another `Db` keeps the tables of one schema out of the queries of another, such as the answers of a tenant out of those of the shared application.
Two Dbs may also be bound to different databases, or to functions that return them, so a statement that mixes them may have no database to run on.

## A qualified name

`declareTable("billing.invoice", ...)` is shorter and needs no option.
But PostgreSQL allows a dot in a name, and the name of a declaration is quoted as it is, so reading the dot would change which table such a declaration names.

## A function

`bindSchema` takes a function that returns the schema, and a declaration could take one too, for a statement over two schemas that both change at runtime.
No use of it is known, and accepting a function later breaks no declaration, so the option takes only a string.
