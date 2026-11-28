# Definitions of functions as values

The function helpers take a function as a definition, a plain value that `defineFunction` builds, and a migration exports it, so that a later migration that replaces or drops the function imports it:

```ts
// 0004_create_add.ts
export const add = defineFunction(
  "add",
  { a: "integer", b: "integer" },
  "RETURNS integer LANGUAGE sql RETURN a + b",
)

export default defineMigration(createFunction(add))
```

```ts
// 0007_swap_add.ts
import { add as previousAdd } from "./0004_create_add.ts"

export const add = defineFunction(
  previousAdd.name,
  previousAdd.parameters,
  "RETURNS integer LANGUAGE sql RETURN b + a",
)

export default defineMigration(replaceFunction(previousAdd, add))
```

A migration that changes a function needs its previous definition, for `from` of `replaceFunction` and for the rollback of `dropFunction`.
With the definition as a value of the module that created the function, the later migration imports it, and the earlier module does not change.

The design gives up a function created by one call: a migration defines the function and passes the definition to `createFunction`.

## The name, the parameters, and the definition as arguments

`createFunction` could take the name, the parameters, and the definition as arguments, alone or beside a definition:

```ts
createFunction("add", { a: "integer", b: "integer" }, "RETURNS integer LANGUAGE sql RETURN a + b")
```

A function written in the call has no value to import, so the first migration that changes it must copy the parameters and the SQL of the call, or edit the module that created it to export them.
A copy must be checked against the call it copies, and an edit changes the module of an applied migration, whose review must check that the SQL stays the same.

## The definition as a property of the step

The step of `createFunction` could carry the function, such as `step.function`, for a later migration to read from an exported step.
A step has only `up`, `down`, and `outsideTransaction`, so that a misspelled `down` rejects when the migration loads, and a property of one helper would be an exception to it, which `combineSteps` and `invertStep` would lose.
A migration would export steps rather than what they describe, and a migration that creates several functions would name each step to export it.

## Definitions in a module of their own

A project could keep every version of a function in a module beside the migrations, such as `functions/add.ts` with `addV1` and `addV2`, which the migrations import.
It needs no helper, and no migration imports another.
The versions of a function then stand apart from the migrations that apply them, under names that tell their order rather than their migration, and a module shared by the migrations grows with every change.
