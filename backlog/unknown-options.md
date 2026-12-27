# Unknown options

A key that a function does not know must fail rather than be ignored, so that a minor version of 1.x can add an option without changing what an existing call does.

- Types of `one` accept any key beside `from`, `to`, and `required`, since the call infers the type of its keys, and the runtime ignores it:

  ```ts
  owner: one(user, { from: "ownerId", to: "id", where: { active: true } }), // also gives the inactive owners
  form: one(form, { from: "formId", to: "id", requird: true }), // is not required
  ```

  `many`, its `through`, and the functions below reject an unknown key of an object literal in types.

- At runtime, `many`, `declareTable`, `declareView`, `createDatabase`, `bindSchema`, `cte`, `transform` of a type, `$transaction`, `delete`, the row locks, and `toSQL` ignore an unknown key too, such as `readOnly: true` of `$transaction` in code without types, which starts a transaction that can write.
  The aggregate functions, `insert`, `update`, and `where`, and the steps and tests of migrations already reject one.

## Preliminary decisions

- `one` rejects every unknown key in types, as `ThroughCheck` rejects `through`: by a type whose property tells the keys that it takes.
  A prototype did so with TypeScript 6 and 7 and kept `required` as optional as it is.
- `one`, `many`, their `through`, `declareTable`, and `declareView` also reject one at runtime, naming the relation or the table: they run once, and an ignored key changes the rows of every query.
- The record of `after` and `before` keeps taking other fields, since it is a row of a result.

## Open questions

- Whether the options of calls, such as `$transaction` and `delete`, reject an unknown key at runtime too.
  The [compatibility rules](compatibility-rules-of-1-0.md#rules) leave unknown keys out of the contract, so this can also come later.
