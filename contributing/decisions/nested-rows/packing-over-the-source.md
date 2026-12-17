# Rows packed over the source of their query

Packing reads the rows of a nested query of columns over the source of the query, such as its table, unless the query needs a derived source of its rows, such as for a limit, `DISTINCT`, or a field that is an expression.

For the fields of each form:

```ts
const forms = await db.form.select("id").select(form => ({
  fields: form.fields.orderBy("position").select("id", "label"),
}))
```

The aggregate reads the table:

```sql
SELECT coalesce(json_agg(json_build_array("form_field"."id"::text, "form_field"."label"::text) ORDER BY "form_field"."position"), '[]'::json) AS "rows"
FROM "form_field" AS "form_field"
WHERE "form_field"."form_id" = "form"."id"
```

Over a derived source, it would read the projections of the query:

```sql
SELECT coalesce(json_agg(json_build_array("subquery"."id"::text, "subquery"."label"::text) ORDER BY "subquery"."$order1"), '[]'::json) AS "rows"
FROM (
  SELECT "form_field"."id" AS "id", "form_field"."label" AS "label", "form_field"."position" AS "$order1"
  FROM "form_field" AS "form_field"
  WHERE "form_field"."form_id" = "form"."id"
) AS "subquery"
```

- A derived source of every query would keep one form of SQL, without rules of the queries that do not need it, and PostgreSQL usually merges it into the same plan.
  For rows of 3 to 30 fields, packing over the table takes 9 to 21% less time to plan and 6 to 16% less for the query of the rows of one parent, its SQL is 24 to 35% shorter, and the time for the rows of 1000 parents is within the noise ([benchmark](../../../benchmarks/suites/packed-sources.ts)).
  kern-orm prepares a query of relations of three levels in 25 to 33% less time ([benchmark](../../../benchmarks/runtime/preparation.bench.ts)).
- A query of one row with a limit could be packed over the table too, as `SELECT json_build_array(...) FROM ... LIMIT 1`, which without an order takes 7 to 19% less time for the rows of one parent.
  But PostgreSQL would then evaluate a column of a view that is an expression at each place that reads it, such as the test of `NULL` and `format`, rather than once.
  With an order, it evaluates a cheap select list before the sort, so it packs every row that it sorts: for rows of 3 fields, it is 2 to 3 times slower with 10 rows of a parent and 4 times with 300.
