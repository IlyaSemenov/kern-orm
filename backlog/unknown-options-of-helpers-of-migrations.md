# Unknown options of helpers of migrations

Some helpers of `kern-migrations` ignore an unknown option at runtime, which the [conventions of argument checks](../contributing/conventions/argument-checks.md) reject, such as in code without types:

- `createIndex` and `dropIndex`: `createIndex("form", ["id"], { uniqe: true })` creates an index that is not unique.
- `buildTriggerModesSql` and `readTriggerModes`: with `schemaName` instead of `schema`, the table resolves by the search path, which may give a table of another schema.
- `replaceView`: with a misspelled `rollback`, the step rolls back by the default strategy.
- `createTable`, `createSingletonIndex`, `createSequence`, the functions that drop what these create, `createExtension`, `defineView`, and `adoptOrCreate`.

## Preliminary decisions

- `checkOptions` of `src/options.ts` checks them.
- It is a minor version whose release note warns about it: a released migration with a misspelled option stops loading, such as when it creates the schema of a new tenant.
