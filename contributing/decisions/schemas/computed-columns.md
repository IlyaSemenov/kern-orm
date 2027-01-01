# Computed columns

A table declares its computed columns by the option `computed` of `declareTable`, a function for each, and queries read them by their keys as the columns of the database:

```ts
const event = declareTable(
  "event",
  {
    id: t.uuid.primaryKey(),
    deliveryId: t.uuid,
    details: t.jsonb.of<{ kind: string }>(),
  },
  {
    computed: {
      kind: event => event.details.getText("kind"),
    },
  },
)

await db.event.select("id", "kind").where({ deliveryId }).orderBy("kind")
```

`defineExpression` holds the same expression without a new concept, but every query has to import and call it, also to filter by a value, and no key names it in `where`, `select`, and `orderBy` ([#12](https://github.com/IlyaSemenov/kern-orm/issues/12)).

## A table rather than a schema

A schema defines relations, so computed columns of a schema could read them, such as `delivery.events.count()`, without writing the keys again.

- A computed column of the table alone, the common case, would then be apart from the columns that it reads, and code of a table without a schema, such as `from(event)`, would lack it.
- Every schema that has the table would declare it, or two schemas would give one key different meanings.
- The relations of the types of the functions would come from the schema whose type they form.

The function of a computed column reads other tables by a query of `from`, whose `where` its author has to write, also where a relation has the same condition.
A schema can define computed columns that read relations later beside those of its tables.

## A function for each column

A callback of all the columns, such as `computed: event => ({ kind: ..., label: ... })`, names the columns of the table once.
But reading one column would build the expressions of all, or the callback would run early to tell the keys, when a table that it reads may not be declared yet.
The keys of an object of functions are known when the table is declared, and a query builds only what it reads.

A computed column cannot read another one: the functions receive only the columns of the database, since TypeScript would have to infer the types of their results from functions whose parameters depend on them.
Two of them share an expression by a common function.

## `"*"` without computed columns

A computed column in `"*"` would make the record of a table hold every value that its queries can name.
But a computed column can be as expensive as a correlated query, so a declaration would slow the queries of `"*"` that do not read it.
It would also make the result of `select("*")` differ from `Selectable`, by which other code types the rows of a table.

`select("*", "kind")` adds one by its key ([decision](../queries/keys-before-a-callback-of-select.md#keys-beside-)).

A spread of the references of a callback includes computed columns, unlike `"*"`.
TypeScript includes their mapped properties in the type of the spread, so the runtime must select them too.

## An expression built on each read

Keeping the expression of each source would build it once and make two reads of a column the same node, by which sort keys and keys of groups recognize a selected expression.
But the source of `db.event` lives as long as the `Db`, so the expression would keep the async context of the first query, such as the locale or the tenant of one request, and give it to the others.
Keeping it by query instead needs a place that every clone of the query and every callback shares.

So each read calls the function, and a node of the AST names the column, by which two reads are one value.
The cost is a contract that nothing checks: a function returns the same expression with the same values throughout one query.
A query built in stages in two contexts that breaks it sorts by the selected value, although the sort key was read in the other context.

## No value forced to `NULL` after a left join

A column of a table without a match is `NULL`, while a computed column is computed over columns of `NULL`, so `coalesce` gives its fallback and a count `0`.
`CASE WHEN` over a column that is never `NULL` would make a computed column `NULL` too.
But it would hide the expression from an index, need such a column, which a view or a table without a primary key may not have, and give another value than the same expression written in the query.

## One member of the type for both kinds of columns

The type of a table could keep the computed columns in a member of their own, and each type of queries would intersect it with `columns`.
For a union of tables, this intersection pairs the columns of one table with the computed columns of another, unless each such type distributes over the tables.
So the type of a table has one member of its columns and computed columns together, for types only, and reading it from a union gives the pairs of each table.

The member alone is not enough for a function generic over `T extends AnyTable & { readonly columns: C }`, which constrains only `columns`.
So `ReadableColumns`, by which the types of queries read the member, intersects it with `columns`, and distributes over the tables so that the intersection keeps the pairs.
A member of `this["columns"] & Computed` would need no distribution, but TypeScript 6 then reports too deep an instantiation of the types of mutations.

The intersection also lets a generic function pass a key of `T["columns"]` wherever a query takes a key of `ReadableColumns<T>`.
For a table without computed columns, `ReadableColumns` is the type of `columns` itself.

## Reading a single value by key

With columns of `Record<string, typeof t.text>` and a numeric computed column `count`, `get(key)` for a `key` of type `string` can return text or a number.
The same lookup for the literal `"name"` can return only text.
Mapping all columns to their possible values would give both calls the wider type, since the string index would stand for `"name"` too.
So `get`, `pluck`, and the aggregate methods map only the keys of the argument, then read the result by that key.
A conditional type on the argument itself would hide the operators of the value in `groupBy(key).pluck(key).having(...)` when the key is a type parameter.

With TypeScript 7, including the [choice of overloads for `select`](../queries/keys-before-a-callback-of-select.md), 145 of the 148 benchmarks shared with the implementation without computed columns take at most 5% more instantiations.
The largest increase is in [`get` of a singleton table](../../../benchmarks/types/queries.bench.ts), from 104 to 118 (13.5%).
The bound query takes 274 instead of 262, and [chains of helpers of relations](../../../benchmarks/types/helpers.bench.ts) take 10–15% fewer.
