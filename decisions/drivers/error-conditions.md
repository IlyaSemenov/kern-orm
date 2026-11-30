# `QueryError` told by the conditions of PostgreSQL

`isQueryError(error, condition)` tells a `QueryError` by the name of its condition, which PostgreSQL gives each SQLSTATE in `errcodes.txt` and PL/pgSQL takes in `EXCEPTION WHEN`, and a check of the violated constraint compares `constraint` of the narrowed error.
`isUniqueViolation(error, constraint?)` is a shortcut for checking unique violations, and also takes the name of the constraint or index:

```ts
// Chosen: one predicate of every condition, by its name
if (
  isQueryError(error, "foreign_key_violation") &&
  error.constraint === "form_field_form_id_fkey"
) {
  // ...
}

// Chosen: a shortcut of a commonly handled condition, with its constraint
if (isUniqueViolation(error, "form_name_key")) {
  // ...
}

// Alternative: a predicate of the constraint of every condition
if (isQueryError(error, "foreign_key_violation", "form_field_form_id_fkey")) {
  // ...
}

// Alternative: constants of the codes
if (error instanceof QueryError && error.code === SqlState.foreignKeyViolation) {
  // ...
}

// Alternative: a member of the class
if (error instanceof QueryError && error.is("foreign_key_violation")) {
  // ...
}
```

`isQueryError` recognizes the error by `instanceof QueryError`, which tells the errors of every copy of `kern-db`, and reads only `code`, which a `QueryError` of every version has.
Its table of the 247 conditions of PostgreSQL 18 by their 251 codes adds 8 KB to a minified bundle, 2.7 KB gzipped, which a bundler drops from an application that does not call `isQueryError`.
`isUniqueViolation` compares the code itself, so an application that calls only `isUniqueViolation` leaves the table out too.

`isUniqueViolation` narrows `constraint` of the error to the type of its argument, so that a check of another constraint that fails keeps a unique violation rather than narrowing it to `never`, and it rejects a constraint that may be `undefined`.
A failed check of a name that is not a single literal, of type `string` or a union of literals, still narrows to `never` an error whose `constraint` an enclosing check narrowed to a type within that of the name.
For example, after a check of `"a"`, a check of a name of type `"a" | "b"` fails when the name is `"b"`, but its false branch is `never`.
Every type predicate that narrows `constraint` has this limit.
One that narrows only `code` would instead narrow to `never` the failed check of a name inside a check of the condition, such as `isUniqueViolation(error)`, which is more common.

The alternatives:

- A constraint argument of `isQueryError` also shortens a check of another condition, such as `foreign_key_violation`, but gives a check of a unique constraint two forms, and has the narrowing of `isUniqueViolation` for every condition.
- A shortcut of each condition, such as `isForeignKeyViolation`, shortens a check of that condition too, but the conditions of PostgreSQL are 247, and a check of the others still takes `isQueryError`.
  A shortcut of another condition joins `isUniqueViolation` when applications commonly handle it.
- Constants of the codes, such as `SqlState.uniqueViolation`, name the codes, but a check still takes `instanceof` and a comparison, and a check of a class compares the prefix of the code.
- A member of `QueryError`, such as `error.is("unique_violation")`, needs no import of its own, but a check still takes `instanceof` first, and an error of an earlier copy of `kern-db`, such as of a driver, lacks a member that a later version adds.
  Orchid ORM has such a member, `isUnique` of its `QueryError`, which tells only `23505`.
- A predicate that reads `code` of any object rather than of a `QueryError` also tells the errors of a client used without `kern-db`, but then also an error that ends the session, such as of `admin_shutdown`, which `kern-db` rejects with `ConnectionError`, and its narrowed type promises only `code`.
