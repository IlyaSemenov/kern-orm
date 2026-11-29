# Plans of a prepared statement in `explainStatement`

`explainStatement` prepares the statement with `PREPARE` under `force_generic_plan` or `force_custom_plan` of `plan_cache_mode`, and executes it with `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) EXECUTE`, its parameters written as literals:

```sql
BEGIN;
SET LOCAL plan_cache_mode = force_generic_plan;
PREPARE kern_db_explain_…(pg_catalog.unknown) AS SELECT x FROM generate_series(1, 10) AS x WHERE x = $1;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) EXECUTE kern_db_explain_…('5');
DEALLOCATE kern_db_explain_…;
ROLLBACK;
```

- A plan of `auto` of `plan_cache_mode` would look like the plan that a driver runs, but a statement with parameters prepared for one execution always runs a custom plan under it, so it would give the custom plan under another name.
- `EXPLAIN (GENERIC_PLAN)` of PostgreSQL 16 explains the generic plan of a statement with parameter references without preparing it, so it needs neither literals nor `DEALLOCATE`.
  It rejects `ANALYZE`, so it gives neither the rows that the plan processes nor its buffer blocks and times, which a check of a plan reads, and PostgreSQL 15 lacks it.
- `EXPLAIN ANALYZE` of the statement with its parameters bound needs no literals either, but PostgreSQL plans it for their values, so it gives only the custom plan.
- Parameters bound to `EXECUTE name($1)` would need no literals, but PostgreSQL rejects them: it does not analyze the arguments of `EXECUTE` with the parameters of the extended protocol, and rejects even `EXECUTE name($1::text)` with `could not determine data type of parameter $1` on PostgreSQL 15 and 18.
  Literals of `literal` give the same values: PostgreSQL coerces a literal to the type of a parameter of the prepared statement as it reads the text of a parameter without a type.
