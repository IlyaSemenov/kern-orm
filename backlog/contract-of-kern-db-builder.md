# Contract of `kern-db/builder`

Authors of other query builders build on [`kern-db/builder`](../docs/database/query-builders.md), as `kern-orm` does.
After 1.0, a function of it can be added in a minor version, but removed or changed only in 2.0, since a `kern-orm` that is already published may call it.
For example, joins that need a new function are released as `kern-db` 1.1 and `kern-orm` 1.16, which requires `^1.1.0`; `kern-orm` 1.15, which requires `^1.0.0`, must keep working with `kern-db` 1.1.

Moving a function to `kern-db/internal` would not free it, since the published `kern-orm` would call it there.

## Work before 1.0

- Hide the constructors of `SqlFragment` and `SqlColumns` and their members `strings`, `values`, `fields`, and `presence`, so that 1.x can change how a fragment is stored.
  No production code outside `kern-db` uses them.
  Keep `SqlFragment` exported, since a builder recognizes a fragment by `instanceof`, and stop exporting `SqlColumnsField`, the type of an element of `fields`, if no declaration names it then.
- Describe `createComment`, `addComment`, `rejectThenable`, and `maxCharacterBytes`, which the ORM uses, in the user documentation.
