# Physical names of declared columns

A column of a declared table or view holds its physical name, recorded as a name of the declaration: `declareTable` and `declareView` name a column by its key, or by the convention of `createTableFactory`, unless `columnName` names it, and leave the column definition that they take as it is.
A declaration of a table or view that reuses the column names it again in the same way, whatever its name in the other declaration.

```ts
const startedAt = t.timestamptz.hasDefault()

const job = declareTable("job", {
  startedAt,
  label: t.text.columnName("title"),
})

const event = declareTable("event", {
  startedAt: job.columns.startedAt,
  finishedAt: job.columns.startedAt,
  label: job.columns.label,
})
// Chosen: `event` reads "startedAt", "finishedAt", and "label"; `job.columns.startedAt` is a copy of `startedAt` that holds "startedAt".
// A name kept in every declaration: `event` reads "startedAt", "startedAt", and "title".
// A name read from the key of each declaration: `event` reads "startedAt", "finishedAt", and "title", and `job.columns.startedAt` is `startedAt` itself, without a name.
```

## A name kept in every declaration

A column that has a name could keep it wherever it goes, which needs no record of where the name comes from.
A column reused under another key, such as for the two times of `event`, would then read one physical column under both keys, silently, since a factory checks only the names that it derives.
A declaration of a table or view declares an object of its own, whose columns its keys name, as they name a type or a shared definition.

## Only a name of `columnName` kept

A declaration could derive again only the names that a declaration derived, and keep a name of `columnName` in every declaration, so that a declaration of the same physical columns, such as a view over the columns of a table, repeats no `columnName`.
The two times of `event` would still read one column when `columnName` names `startedAt` in `job`, and whether a reused column takes the name of its key would depend on how the other declaration names it.

## A name read from the key of each declaration

A declaration without a factory can keep each column as the object of its definition and leave the name to the code that reads it, as the key under which the declaration has the column.
`job.columns.startedAt` is then `startedAt` itself, so code can compare the two.

It gives up the name of such a column outside its declaration.
`job.columns.startedAt`, taken into something that is not a declaration of a table or view, such as the rows that a statement of SQL text declares, has no key to read its name from, whereas a column of a table of a factory holds its name, so the two ways of declaring a table would differ in what `columns` of the table gives.

## Cost

- A declaration copies each column that it takes from outside a declaration, so `job.columns.startedAt` is not `startedAt`.
- A column of a table or view that another declaration reuses takes its name there, rather than keeping a name of `columnName`, or the name that a factory derived for its first key; `columnName` of the reused column, such as `job.columns.label.columnName("title")`, names it for that declaration.
- A factory checks the name that it derives for a reused column against the other columns of the declaration, so a factory of `toSnakeCase` rejects `{ id: source.columns.id, note: t.text.columnName("id") }`, which a factory that keeps the name of the reused column accepts.
- A column has one more attribute, `nameDeclared`, which tells whether its name comes from a declaration of a table or view; calling `columnName()` sets it to `false` on the returned column.
