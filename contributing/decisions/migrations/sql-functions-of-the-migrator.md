# Functions of SQL text exported by the migrator

The root of `kern-migrations` re-exports the functions of `kern-db` that build SQL without parameters, `sqlText`, `sql`, `joinSql`, `identifier`, `literal`, and `unsafeSql`, of the copy of `kern-db` that it imports, so that a migration that passes a value to a helper imports one package:

```ts
import { addColumn, defineMigration, literal } from "kern-migrations"
```

The design gives up one entry point of each function: an editor offers `literal` of `kern-db`, `kern-orm/db`, and `kern-migrations`, and `sql`, `joinSql`, `identifier`, and `unsafeSql` also of the root of `kern-orm`, which build expressions of the ORM.

## Imports from `kern-db` or `kern-orm/db`

A migration could import the functions from the database layer, which keeps one entry point of each.
It would then import a second package for a value in a helper, choose `kern-orm/db` or `kern-db` by whether the application uses the ORM, and take a fragment of the copy of `kern-db` of the application, which a helper rejects when the migrator imports another copy.

## An entry point `kern-migrations/db`

A subpath could re-export all of `kern-db`, as `kern-orm/db` does.
The migrator has no database layer of its own to give, and the subpath would raise the question of `kern-migrations/db/types` and of the drivers.

## Every function of `kern-db`, or only the common ones

`param` builds a parameter, which helpers reject, and `createDatabase` and the drivers build no SQL.
`unsafeSql` stays, though helpers take a string of SQL, since a helper of a project that takes `SqlInput` needs it to compose a string into `sqlText`.
