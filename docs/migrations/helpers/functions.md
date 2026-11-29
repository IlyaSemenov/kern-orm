# Functions

Create a function in a migration, and replace it, change its parameters, or drop it in later migrations.

## Create a function

Define the function with `defineFunction`: its name, its parameters by name, and the rest of the function after its parameters.
Export the definition from the module of the migration and pass it to `createFunction`; a later migration that replaces or drops the function imports the definition, so this migration never changes:

```ts [src/migrations/0004_create_add.ts]
import { createFunction, defineFunction, defineMigration } from "kern-migrations"

export const add = defineFunction(
  "add",
  {
    a: "integer",
    b: "integer",
  },
  "RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + b",
)

export default defineMigration(createFunction(add))
```

Give a parameter as its type, such as `"text"`, or as an object of:

- `type`: the type of the parameter, such as `"jsonb"`;
- `mode`: `"in"`, the default, `"out"`, `"inout"`, or `"variadic"`;
- `default`: the SQL value that a call without the parameter takes, such as `"null"`.

```ts
export const enqueue = defineFunction(
  "enqueue",
  {
    task: "text",
    payload: { type: "jsonb", default: "null" },
    id: { mode: "out", type: "bigint" },
  },
  `LANGUAGE sql
  BEGIN ATOMIC
    INSERT INTO job (task, payload) VALUES (enqueue.task, enqueue.payload) RETURNING job.id;
  END`,
)
```

Rolling back drops the function by the types of its parameters, so it drops this function and keeps its overloads.
It fails when other objects depend on the function, such as a trigger.

## Replace the definition of a function

Import the definition of the function from the migration that defined it last, define the function again, and pass both definitions to `replaceFunction`:

```ts [src/migrations/0007_add_nulls.ts]
import { defineFunction, defineMigration, replaceFunction } from "kern-migrations"

import { add as previousAdd } from "./0004_create_add.ts"

export const add = defineFunction(
  previousAdd.name,
  previousAdd.parameters,
  "RETURNS integer LANGUAGE sql IMMUTABLE RETURN coalesce(a, 0) + coalesce(b, 0)",
)

export default defineMigration(replaceFunction(previousAdd, add))
```

Applying replaces the definition with `CREATE OR REPLACE FUNCTION`, which keeps the owner and grants of the function and the objects that depend on it, and fails when the target schema has no such function.
Rolling back restores the previous definition the same way.

Both definitions give the name and the parameters that the function has, with each type written the same, such as `integer` in both rather than `int` in one.
The default of a parameter may differ between them, but not whether the parameter has one, since PostgreSQL cannot remove a default.
To change what `CREATE OR REPLACE FUNCTION` cannot change, such as the types of the parameters or the return type, [recreate the function](#change-the-parameters-of-a-function).

## Change the parameters of a function

PostgreSQL changes the number or the types of the parameters of a function, or its return type, only by dropping the function and creating it again.
Pass `recreateFunction` the definitions of the function before and after the change:

```ts [src/migrations/0008_add_third_number.ts]
import { defineFunction, defineMigration, recreateFunction } from "kern-migrations"

import { add as previousAdd } from "./0007_add_nulls.ts"

export const add = defineFunction(
  "add",
  {
    ...previousAdd.parameters,
    c: { type: "integer", default: "0" },
  },
  "RETURNS integer LANGUAGE sql IMMUTABLE RETURN coalesce(a, 0) + coalesce(b, 0) + c",
)

export default defineMigration(recreateFunction(previousAdd, add))
```

It builds two steps: the first drops the function, and the second creates it again and gives it the owner and the privileges that the dropped function had.
Rolling back drops the new function and creates the previous one the same way.

A function that `dropFunction` drops and `createFunction` creates again gets the privileges of a new function instead, those of the default privileges of its owner: a grant of `EXECUTE` to a role is gone, and by default `PUBLIC` gets back the `EXECUTE` that you revoked.

When other steps must run while the function does not exist, such as a change of a table that its body depends on, put them between the two steps.
Drop a function before the functions that it calls, and create them in reverse order:

```ts
const [dropFirstJob, createFirstJob] = recreateFunction(previousFirstJob, firstJob)
const [dropNextJob, createNextJob] = recreateFunction(previousNextJob, nextJob)

export default defineMigration([
  dropNextJob,
  dropFirstJob,
  addColumn("job", "priority", "integer NOT NULL DEFAULT 0"),
  createFirstJob,
  createNextJob,
])
```

Keep both steps in one migration: the second step fails without the first.

When the function has an owner other than the role of the migration, the second step gives the function back to that owner: unless the role of the migration is a superuser, it must be able to `SET ROLE` to the owner, and the owner must have `CREATE` on the schema of the function.
When the new function has other privileges than the dropped one had, the step revokes and grants them as the owner, which requires the role of the migration to inherit the privileges of the owner, as a member of the owner does by default; otherwise the step fails.
The owner grants the privileges again, so a privilege that another role granted with its grant option becomes one that the owner granted, and revoking the grant option from that role with `CASCADE` no longer revokes it.

Recreating a function fails when other objects depend on it, such as a trigger, and does not keep its comment.

## Drop a function

Import the definition of the function from the migration that defined it last and pass it to `dropFunction`: rolling back creates the function again from it.

Rolling back a dropped function does not restore its grants and comment.
