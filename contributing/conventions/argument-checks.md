# Checks of arguments

Which arguments of public functions to check at runtime, for calls that bypass types, such as from JavaScript or with `any`.

- Leave the arguments to types by default: the kind and the shape of a value, the values of options, and extra positional arguments, such as the count in `take(2)`.
  A wrong value usually fails by itself, and checks of every argument would add code, tests, and errors to maintain for calls that types reject.
- In `kern-migrations`, reject unknown names of options, since a misspelled one would silently change the schema otherwise or run the call on another one.
  For a new set of options, use `checkOptions`, and pass the known options as an object literal, so that types compare them with the type of the options.
  In `kern-orm`, the declarations, such as of relations and sequences, and the aggregates do so with `rejectUnknownOptions`.
- Add another check only for a concrete mistake that users are likely to make, and that either silently changes data or a schema, or fails with an error that does not lead to it.
  That a wrong value is possible is not enough: weigh the consequences of the mistake against the code and the tests of the check, and against released migrations with such a value, which the check would keep from loading.
  For example, `migrate` rejects a client of PostgreSQL in place of its driver and an object of migrations in place of a history, and `defineMigrations` a string of `searchPath`, whose characters would be taken for schemas.
  - Tell in the error what to pass instead.
  - Check the members of a value rather than its identity when it may come from [another copy of the package](../architecture/compatibility.md), from JSON, or from a user who implements the contract, as `isDriver` of `kern-db` does.
- Check the arguments before the function sends a statement or changes anything, and test it, such as with a driver that rejects all statements.
- Throw `TypeError` for an argument of a wrong kind or shape, and `Error` for one that is valid by itself but does not apply, such as `distinct` of a query of one row.
