# Releasing 1.0

## Review of the public contract

Go through each entry point of the packages that reach 1.0 and through their user documentation:

- functions and other values that no use needs, and names that the vocabulary of the documentation no longer uses, starting with [`kern-db/builder`](extension-points-of-kern-db.md);
- the types that `kern-migrations` exports, by the rules of [public and internal types](../contributing/architecture/compatibility.md#public-and-internal-types);
- observable behavior that applications rely on beyond the signatures, such as the classes and fields of errors, including the [classification](../docs/orm/errors.md#lost-connections) of failures whose outcome is unknown, defaults, and the decoding of the values of PostgreSQL.

## Last version before 1.0

Once all planned breaking changes are in place, run the last 0.x versions in applications that use the packages and in the extension packages, also emitting the declarations of their helpers, and fix what breaks.

## Release

Apply the [compatibility rules of 1.x](compatibility-rules-of-1-0.md) to the documents that they list, and add the changeset of the three packages.
After the release, add the [test of the published `kern-orm` 1.0.0](compatibility-rules-of-1-0.md#test-of-emitted-declarations) with the current `kern-db`.
