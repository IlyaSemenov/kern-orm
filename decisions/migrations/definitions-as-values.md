# Definitions of views and functions as values

The view and function helpers take a view or a function as a definition, a plain value that `defineView` or `defineFunction` builds, and a migration exports it, so that a later migration that replaces or drops the view or the function imports it:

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

A view follows the same convention:

```ts
// 0005_create_public_form.ts
export const publicForm = defineView("public_form", "SELECT id, name FROM form")

export default defineMigration(createView(publicForm))
```

```ts
// 0008_drop_public_form.ts
import { publicForm } from "./0005_create_public_form.ts"

export default defineMigration(dropView(publicForm))
```

A trigger follows it too: a migration exports the definition that `defineTrigger` builds, and a later migration that drops the trigger imports it for the rollback of `dropTrigger`.

A migration that changes a view or a function needs its previous definition: for `from` of `replaceView` and `replaceFunction`, and for the rollback of `dropView` and `dropFunction`.
With the definition as a value of the module that created the view or the function, the later migration imports it, and the earlier module does not change.

The design gives up the shortest migration that creates a view or a function: for a later migration to import the definition, the migration names and exports it apart from the call of `createView` or `createFunction`.

## Positional arguments

`createView` and `createFunction` could take what they define as arguments, alone or beside a definition:

```ts
createView("public_form", "SELECT id, name FROM form")
createFunction("add", { a: "integer", b: "integer" }, "RETURNS integer LANGUAGE sql RETURN a + b")
```

A view or a function written in the call has no value to import, so the first migration that changes it must copy the query and the options, or the parameters and the SQL, of the call, or edit the module that created it to export them.
A copy must be checked against the call it copies, and an edit changes the module of an applied migration, whose review must check that the SQL stays the same.

## The definition as a property of the step

The step of `createView` or `createFunction` could carry what it creates, such as `step.function`, for a later migration to read from an exported step.
A step has only `up`, `down`, and `outsideTransaction`, so that a misspelled `down` rejects when the migration loads, and a property of one helper would be an exception to it, which `combineSteps` and `invertStep` would lose.
A migration would export steps rather than what they describe, and a migration that creates several views or functions would name each step to export it.

## Definitions in a module of their own

A project could keep every version of a view or a function in a module beside the migrations, such as `functions/add.ts` with `addV1` and `addV2`, which the migrations import.
It needs no helper, and no migration imports another.
The versions then stand apart from the migrations that apply them, under names that tell their order rather than their migration, and a module shared by the migrations grows with every change.
