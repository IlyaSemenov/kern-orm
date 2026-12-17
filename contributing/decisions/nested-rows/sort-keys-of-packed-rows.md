# Sort keys of packed rows

Packed rows are aggregated in the order of the query by its sort keys, rather than by the numbers of the rows.

For the fields of each form in order:

```ts
const forms = await db.form.select("id").select(form => ({
  fields: form.fields.orderBy("position").select("id", "label"),
}))
```

The aggregate sorts by the sort key, shown without the packing of the rows:

```sql
SELECT coalesce(json_agg(json_build_array(...) ORDER BY "form_field"."position"), '[]'::json) AS "rows"
FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id"
```

Numbering the rows in a derived source instead, as the benchmark does:

```sql
SELECT coalesce(json_agg(json_build_array(...) ORDER BY "subquery"."number"), '[]'::json) AS "rows"
FROM (SELECT row_number() OVER (ORDER BY "form_field"."position") AS "number", "form_field"."id" AS "id", "form_field"."label" AS "label" FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id") AS "subquery"
```

- Numbering would be 11 to 40% slower than sorting by the sort key in a derived source too ([benchmark](../../../benchmarks/suites/sort-keys.ts)), and could not sort by a window function, which PostgreSQL rejects in a window definition.
