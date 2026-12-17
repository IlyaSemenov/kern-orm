# Extensions of the ORM as packages of the scope `@kern-orm`

A solution of a task of applications built on the queries of the ORM, such as moving a record to a position in an ordered list, is a package of its own in the scope `@kern-orm`, such as `@kern-orm/reorder` in `packages/reorder`, rather than a part of `kern-orm`.
It requires `kern-orm` as a peer dependency by a range of one minor line and uses only its public API.

```ts
import { reorder } from "@kern-orm/reorder"

await reorder(db.field.where({ formId }), { id: fieldId, column: "position", index: 3 })
```

Publishing extensions separately keeps higher-level operations out of `kern-orm`.
It has no plugin interface, registration, or augmentation of queries: a function of a query is enough until an extension needs more.

An extension that only calls methods on the application's queries needs only type imports from `kern-orm`.
An extension that imports standalone functions such as `reverseOrderBy` must share the application's copy of `kern-orm`, since each copy has its own query classes.
Delegating construction to the copy that created the query would allow duplicate installations, but would require a shared protocol for the internal nodes and result conversions across versions.

## A subpath of `kern-orm`

The extension could be a subpath of `kern-orm`, such as `kern-orm/reorder`, as `kern-orm/types` is.
An application would install one package, every combination of the ORM and the extension would be the one version tested together, and the types of the queries that the extension relies on would change with it, without a range between the packages.

Before 1.0, a new minor version of `kern-orm` leaves the range of the extension, so changesets releases the extension with a patch and its new range, and an application updates both packages together, as it does for `kern-migrations` and `kern-db`.
After 1.0, the range covers the major line, and only a change of the public API of `kern-orm` breaks the extension.
The boundary of the public API would otherwise hold only by a check of imports, and a fix of the extension would release `kern-orm`.

## An unscoped package

The extension could be named `kern-reorder`, as `kern-migrations` and `kern-jobs` are.
Those work without the ORM, with `kern-db` or another client; an extension works only with the queries of `kern-orm`, which the scope tells, as it does for `@kern-orm/orchid-interop`.
