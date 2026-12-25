# Unions of queries

`unionAll` takes queries and returns a query over all their rows, which has selected their fields:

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
  But the rows of one list do not always need a tag, its field would need a name that no query uses, and `fixed` already gives a query a tag under a key and with a value that the application chooses.

## Queries with different fields

A feed shows records of different kinds, such as messages, each with its author, and events, each with what changed.
Its page needs the order, the cursor, and the limit to apply to all of them, but only their common columns, such as a time and an identifier.

- `UNION ALL` requires the same number of columns, whose types PostgreSQL can convert to a common one, so an application that writes it selects `NULL` in place of each field of the other kinds, and gets records of nullable fields that do not tell which of them a kind has.
- A query of the common columns of the page needs another query for the records of each kind by their identifiers, and code that puts the records back in order.

So each query selects what its records need, and every other field than the common columns is only in the records.

- PostgreSQL would convert the values of a field of different types to a common type, or reject them.
  Each query gives its text instead, and the position of the query tells how to decode it.
- A clause could read such a field as `NULL` in the rows of the queries that lack it.
  But the type of the field would then differ between a clause and a record, and an application that needs such a column can select `param(type, null)` in the queries that lack it.

## The fields selected

The query over the rows starts with all their fields, whereas `from(query)` starts without fields.
The queries have already named the fields of the list, and `unionAll(...).select("*")` at every call would only repeat it.

## Columns selected by name

A query over `unionAll` rejects `select("*")` and a spread of the references of its callback.

- Types do not see every common column, such as a field that a query selects by a condition, or one of a query chosen by a condition.
  `"*"` would select it, also in place of another field, whose type its value would then get.
- The query has already selected all the fields, and after `clearSelect`, the names of the columns also tell the reader which fields the records have.

## `UNION ALL` alone

`distinct()` of the returned query removes duplicates, as `UNION` does, when its selected fields are common columns.
A condition of `exists` or of its negation keeps the rows that another query has or lacks, which covers the common uses of `INTERSECT` and `EXCEPT`.

## A limit inside each query

PostgreSQL does not apply the limit of the query over the rows inside each query, so it can read all their rows to return a page, although it can also merge the queries in the order of their indexes.
In a [benchmark](../../../benchmarks/suites/union-limit.ts) of two queries of 3000 rows each and a page of 50 in the order of an index, the order and the limit inside each query too make PostgreSQL 19 faster:

- for columns, 62 to 82 times at the first page and after a row, and 4.4 to 4.8 times after an offset of 1000;
- for a value of a related record in each query, 73 to 95 times, and 4.9 to 5.2 times.

So lowering copies the clauses where the result cannot change, rather than leave the copies to applications, which would have to repeat the filters, the boundary of `after`, and the sum of the limit and the offset in each query.
A page sorted by text, whose collation kern-orm does not know, depends on the plan that PostgreSQL chooses for the limit outside.
