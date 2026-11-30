# Query Comments

To find the statement of a query in PostgreSQL, such as in `pg_stat_activity` or in the log of slow statements, label it with `comment`, which starts its SQL with the label in a comment:

```ts
const forms = await db.form
  .where({ published: true })
  .select("id", "name")
  .comment("forms:published")
// SQL: /* forms:published */ SELECT ...
```

Give each operation a short label that stays the same on every call, so that one filter finds all its statements, such as `WHERE query LIKE '/* forms:published */%'` in `pg_stat_activity`.

Queries of tables, [`$select`](./queries/selecting#several-queries-at-once), and [`$query`](./queries/sql-statements#comments), as well as inserts, updates, and deletes, take a comment.
The queries that you derive from a query with a comment keep it, such as `db.form.find(id).comment("forms:save").update(values)`; a later `comment` replaces it, and `comment(null)` removes it.

Only the query that runs the statement writes its comment: a query nested in another one, such as in a selection or in `in`, leaves its comment out.

`pg_stat_statements` ignores comments when it groups statements, so statements that differ only in their comments share one entry, which shows the text of the first of them, with its comment or without one.
