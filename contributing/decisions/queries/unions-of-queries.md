# Unions of queries

`unionAll` takes queries of the same fields and returns a query over all their rows, which has selected the fields:

```ts
const activity = await unionAll(createdQuery, submittedQuery)
  .orderBy({ createdAt: "desc" })
  .limit(20)
```

## A function of the queries

- A method, `createdQuery.unionAll(submittedQuery)`, treats one of the queries as the main one.
  It also leaves unclear whether an order or a limit called before it applies to the first query or to all the rows; Orchid ORM decides by the place of the call.
- A method of a `Db`, `db.$unionAll(...)`, repeats the `Db` that the queries are bound to, and needs a counterpart in the schema for unbound queries.
  `from(query)` takes the binding of its query, and so does `unionAll`.
- An object of the queries, `{ created: createdQuery, submitted: submittedQuery }`, could tag each row by its key.
  But the rows of one list do not always need a tag, and its field would need a name that no query uses.

## The fields selected

The query over the rows starts with all their fields, whereas `from(query)` starts without fields.
The queries have already named the fields of the list, and `unionAll(...).select("*")` at every call would only repeat it.

## `UNION ALL` alone

`distinct()` of the returned query removes duplicates, as `UNION` does.
A condition of `exists` or of its negation keeps the rows that another query has or lacks, which covers the common uses of `INTERSECT` and `EXCEPT`.

## A limit inside each query

PostgreSQL does not apply the limit of the query over the rows inside each query, so it can read all their rows to return a page, although it can also merge the queries in the order of their indexes.
In a [benchmark](../../../benchmarks/suites/union-limit.ts) of two queries of 3000 rows each and a page of 50 in the order of an index, the order and the limit inside each query too make PostgreSQL 19 faster:

- for columns, 62 to 82 times at the first page and after a row, and 4.4 to 4.8 times after an offset of 1000;
- for a value of a related record in each query, 73 to 95 times, and 4.9 to 5.2 times.

So lowering copies the clauses where the result cannot change, rather than leave the copies to applications, which would have to repeat the filters, the boundary of `after`, and the sum of the limit and the offset in each query.
A page sorted by text, whose collation kern-orm does not know, depends on the plan that PostgreSQL chooses for the limit outside.
