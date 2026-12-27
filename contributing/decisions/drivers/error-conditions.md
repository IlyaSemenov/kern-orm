# `QueryError` told by the conditions of PostgreSQL

`isQueryError(error, condition)` tells a `QueryError` by the name of its condition, which PostgreSQL gives each SQLSTATE in `errcodes.txt` and PL/pgSQL takes in `EXCEPTION WHEN`, and a check of the violated constraint compares `constraint` of the narrowed error.
`isUniqueViolation(error, constraint?)` and `isForeignKeyViolation(error, constraint?)` are shortcuts for the violations that applications commonly handle.
Both accept an optional constraint name, and `isUniqueViolation` also accepts the name of a unique index:

```ts
// Chosen: one predicate for all conditions, by name
if (isQueryError(error, "check_violation") && error.constraint === "form_field_position_check") {
  // ...
}

// Chosen: a shortcut for a commonly handled violation, with its constraint
if (isUniqueViolation(error, "form_name_key")) {
  // ...
}
if (isForeignKeyViolation(error, "form_field_form_id_fkey")) {
  // ...
}

// Alternative: a constraint argument for every condition
if (isQueryError(error, "check_violation", "form_field_position_check")) {
  // ...
}

// Alternative: constants of the codes
if (error instanceof QueryError && error.code === SqlState.checkViolation) {
  // ...
}

// Alternative: a member of the class
if (error instanceof QueryError && error.is("check_violation")) {
  // ...
}
```

`isQueryError` recognizes the error by `instanceof QueryError`, which tells the errors of every copy of `kern-db`, and reads only `code`, which a `QueryError` of every version has.
Its table of the 247 conditions of PostgreSQL 19 by their 251 codes adds 8 KB to a minified bundle, 2.7 KB gzipped, which a bundler drops from an application that does not call `isQueryError`.
The shortcuts compare the code themselves, so an application that calls only them leaves the table out too.

`isForeignKeyViolation` matches two conditions, `foreign_key_violation` and `restrict_violation`.
PostgreSQL 18 changed the code of a delete or an update that `RESTRICT` of a foreign key forbids from the first to the second ([release notes](https://www.postgresql.org/docs/18/release-18.html)), so a check of one condition would miss a violation or depend on the version of the server and on the action of the foreign key.
The shortcut identifies the violated foreign key.
Its caller interprets the violation in the context of the operation, such as inserting a field or deleting its form.

Each shortcut narrows `constraint` of the error to the type of its argument, so that a check of another constraint that fails keeps the violation rather than narrowing it to `never`, and it rejects a constraint that may be `undefined`.
A failed check of a name that is not a single literal, of type `string` or a union of literals, still narrows to `never` an error whose `constraint` an enclosing check narrowed to a type within that of the name.
For example, after a check of `"a"`, a check of a name of type `"a" | "b"` fails when the name is `"b"`, but its false branch is `never`.
Every type predicate that narrows `constraint` has this limit.
One that narrows only `code` would instead narrow to `never` the failed check of a name inside a check of the condition, such as `isUniqueViolation(error)`, which is more common.

The alternatives:

- A constraint argument of `isQueryError` also shortens a check of another condition, such as `check_violation`, but gives a check of a unique constraint two forms, and has the narrowing of the shortcuts for every condition.
- A separate predicate for each condition, such as `isCheckViolation`, shortens a check of that condition too, but the conditions of PostgreSQL are 247, and a check of the others still takes `isQueryError`.
  Add another shortcut when applications commonly handle the violation.
- Constants of the codes, such as `SqlState.uniqueViolation`, name the codes, but a check still takes `instanceof` and a comparison, and a check of a class compares the prefix of the code.
- A member of `QueryError`, such as `error.is("unique_violation")`, needs no import of its own, but a check still takes `instanceof` first, and an error of an earlier copy of `kern-db`, such as of a driver, lacks a member that a later version adds.
  Orchid ORM has such a member, `isUnique` of its `QueryError`, which tells only `23505`.
- A predicate that reads `code` of any object rather than of a `QueryError` also tells the errors of a client used without `kern-db`, but then also an error that ends the session, such as of `admin_shutdown`, which `kern-db` rejects with `ConnectionError`, and its narrowed type promises only `code`.
