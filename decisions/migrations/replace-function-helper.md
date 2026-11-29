# `replaceFunction` as a helper of its own

`replaceFunction` takes the definition of a function before and after the change, as `replaceView` takes those of a view, and its rollback restores the previous definition:

```ts
const add = defineFunction(
  "add",
  { a: "integer", b: "integer" },
  "RETURNS integer LANGUAGE sql RETURN a + b",
)

replaceFunction(
  add,
  defineFunction(add.name, add.parameters, "RETURNS integer LANGUAGE sql RETURN b + a"),
)
```

The design gives up one helper for both: a migration that replaces a function cannot copy the call of `createFunction` and add an option.

## An option of `createFunction`

`createFunction` could take `replace: true`, as that of node-pg-migrate does, and build `CREATE OR REPLACE FUNCTION`.
Its rollback would drop the function, as node-pg-migrate does, rather than restore the definition that the migration replaced, which the call does not give.
An option of the previous definition, such as `replaces: previousAdd`, would give it, under a name that says that the helper creates.

`replaceFunction` has no option of rollback, unlike `replaceView`: both definitions give the same name and parameters, so both directions replace the same overload.
