# Parameters of keys without `param`

A key of a [query of groups](../contributing/architecture/queries/aggregates.md#groups) with a value interpolated into it, such as ``sql(t.date)`(${submission.createdAt} at time zone ${timeZone})::date``, fails in `HAVING` also when the condition reads it through its selected field, since the compiler binds only the parameter of a cast, such as of `param(type, value)`, once, so the copy of the key there has a parameter of its own.
Users must create the parameters of such a key with `param`, as [the grouping guide](../docs/orm/queries/aggregates.md#keys-of-expressions) explains, while the same value without it needs no type anywhere else.

- Preliminary decision: keep `param` as the way to bind a value once, since binding the copies of a value together changes the rows of queries that work:
  - PostgreSQL merges keys of equal text, so a query of 100 rows that groups twice by ``sql(t.integer)`(nextval('s') % ${2}::bigint)::int` `` gives one group of 100 with a parameter for each key and two groups of 50 with a common one, under `plan_cache_mode = force_generic_plan`.
  - [Parameters](../docs/orm/types.md) of plain values are documented to be bound apart at each place.
- Binding them together is safe only in a statement that PostgreSQL rejects otherwise, which the text of a fragment does not tell: a copy of a key in `HAVING` also works with a parameter of its own when the key reads no column, or when the query groups by the primary key too.
- A parameter node reused by one expression in contexts that infer different types, such as an untyped expression compared with an `integer` and with a `text` column, also needs a parameter for each place, since PostgreSQL deduces one type of a parameter.
- Decide whether the error of such a query can tell to use `param`.
