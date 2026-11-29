# Fragments of `kern-db` in the templates of `kern-orm`

`kern-db` and `kern-orm` each have a template `sql` with `joinSql`, `identifier`, `unsafeSql`, and `param`: those of `kern-db` create a `SqlFragment`, text with parameters, and those of `kern-orm` an expression, a node of its AST with operators.
Interpolation goes one way: a template of `kern-orm` takes a fragment of `kern-db`, and a template of `kern-db` takes no expression.

`SqlPart` of the root of `kern-orm`, `AnyExpression | SqlFragment`, is the type of an expression or a fragment of `kern-db`, so a function of hand-written SQL has one type for a part that it interpolates, whichever package built the part:

```ts
import { aliasOf, identifier, param, sql, unsafeSql } from "kern-orm"
import type { SqlPart } from "kern-orm"
import { literal } from "kern-orm/db"

function insertFailuresSql(source: SqlPart, failedAt: SqlPart) {
  return sql`INSERT INTO ${db.job} (task, run_at) SELECT s.task, ${failedAt} FROM ${source} AS s`
}

const s = aliasOf(db.job, "s")
const now = sql`coalesce(${param(t.timestamptz.nullable(), time)}, statement_timestamp())`

insertFailuresSql(sql`returned`, now)
insertFailuresSql(identifier("returned"), s.runAt)
insertFailuresSql(sql`returned`, unsafeSql(clockSql))
insertFailuresSql(sql`returned`, literal(time))
```

This contract of interpolation holds whichever functions an application imports.
The convention of an application is apart from it: it builds its SQL with the functions of the root of `kern-orm`, each of which returns an expression, so that its functions return expressions alone, each of the type that `sql` or `param` gives it.
The functions of `kern-db`, which `kern-orm/db` re-exports, are for statements that run without the ORM, such as of a migration or of `query` of a `Database`, and a fragment that such a statement shares with a statement of the ORM is a `SqlFragment`, which both take.

The cost is two functions of each name in `kern-orm`, at its root and in `kern-orm/db`, as of `defineType` ([decision](../types/type-names-of-both-packages.md)): an editor offers both to import.
`literal` of `kern-db` has no expression at the root, whose `literal` is the field of a selection, so it stays a fragment of `kern-db`, which a `SqlPart` takes.

The alternatives:

- A template of `kern-db` that takes an expression, through a member that a binder of the ORM renders, would let a fragment of either kind nest in the other, so a module could mix both functions `sql`.
  But an expression is not SQL text on its own: the name of its table takes the PostgreSQL schema of its statement, a query in it is lowered into a statement, and the aliases of its sources are created by the compiler, so only the compiler of the ORM renders it.
  The types of `query` and `script` of a `Database`, of `queryOn`, and of the helpers of the migrator would then take a fragment that holds an expression, and reject it only when the statement compiles, where they reject it in types.
  Lowering, the aliases that SQL text reserves, and the check of the `Db` of a table would visit the fragments of `kern-db` for the expressions in them, or the ORM would copy each such fragment into a node when it is interpolated.
- A fragment with a type parameter of what it holds, nothing by default, such as `SqlFragment<AnyExpression>`, would keep that rejection in types, and the signatures of `kern-db` that take a fragment would stay as they are.
  But `sql` and `joinSql` of `kern-db`, and every function that nests a part, would carry the parameter to keep what the nested fragments hold, the ORM would still visit the fragments of `kern-db` as above, and such a fragment has no operators, so a condition of `where` would stay an expression of `sql` of `kern-orm`.
- An expression that extends `SqlFragment` would be one type for the parameters of functions.
  But a `SqlFragment` has neither operators nor the type of a value, so nothing would take it where an expression goes, such as in `where`, and the templates of a `Database` would take every expression in types.
- `SqlPart` with `unsafeSql` of `kern-db` alone would add no function to the root.
  But a function that returns the text of `unsafeSql` would return a `SqlFragment`, so the functions of one module would return two types, or wrap it in `sql`.
- `AnyExpression` as the type of every part, without `SqlPart`, would add no type.
  But a function that interpolates a part would reject what its template takes, such as a fragment of `literal`, the columns of `columnsOf`, and a fragment shared with a statement that runs without the ORM, and each caller would wrap it in `sql`.
- `literal` of `kern-db` as an expression of the root under another name, such as `sqlLiteral`, would leave no function of fragments to `kern-orm/db`.
  But one function would have two names, where every other function of fragments keeps its name in both packages.
