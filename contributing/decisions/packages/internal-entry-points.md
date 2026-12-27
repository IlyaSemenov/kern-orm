# Internal entry points for the types of declarations

`kern-db/internal` and `kern-orm/internal` export the types that the declarations of consumers name but users do not write, such as `InitialQueryState`, and the public entry points export the other types, with the exceptions [below](#exceptions).

A library that exports a query, a type, or a helper emits a declaration with its inferred type, and TypeScript rejects one that it cannot name with TS2883.
So each type that an inferred type references needs an entry point, and a minor version of `kern-orm` must be free to change most of them, such as the parts of the state of a query, while the declarations that name them keep working.
A path of `/internal` tells that code must not rely on the type through it, in an import and in an emitted declaration alike:

```ts
export declare const now: import("kern-orm/internal").NonNullUntypedExpression
```

The other types of the public entry points have a use in code of users or extensions; making an internal type public later breaks nothing while its internal entry point still exports it, and the reverse does.

The state of a query is internal too, although the extensions constrain it: `ListQueryState` and `RecordListQueryState` name the queries that they take without naming its parts, and `TransformedQueryOf` the query that they return.
Exporting `SelectQueryState` for them would make every part that an extension reads, such as `guaranteed`, a contract.

TypeScript finds an entry point only when the program loads it, so the declarations of the public entry points import the internal one without names.
tsdown drops such an import from the sources, also as `export type {} from "./internal"`, so `tsdown.config.ts` adds it as a banner of the declarations.
The counts of `bench:types` are the same as with all types exported from the roots.

## Exceptions

`kern-orm/types` and the entry points of `kern-db` other than the root, such as `kern-db/types`, `kern-db/builder`, `kern-db/postgres-js`, and `kern-db/testing`, export the types that their values name instead of importing another entry point:

- `kern-orm/internal` loads the declarations of `Database`, which need `AbortSignal`, so a program with the library of ES2022 alone could not import `kern-orm/db/types`.
- Where `kern-db` resolves, as with npm, TypeScript can name a type that `kern-orm` re-exports through an entry point of `kern-db` that the program loads.
  If `kern-db/postgres-js` loaded the root, the declarations of a package that requires only `kern-orm` would name `Driver` through `kern-db`, and fail for a consumer that cannot resolve it.

For the second reason, `kern-orm` and `kern-orm/db` also export the types of `kern-db/internal`.
In a program with `moduleResolution: "bundler"`, it still names some types through `kern-db`, as it does with every type exported from the root, so the [user documentation](../../../docs/orm/queries/composing.md#queries-in-a-published-package) tells authors of packages to emit declarations with `nodenext`.

## An entry point `kern-orm/db/internal`

The types of `kern-db/internal` could have an entry point of their own in the ORM, so that the root and `kern-orm/db` would not offer them.
In a prototype with `module: "nodenext"`, installed as with pnpm and as with npm, where `kern-db` resolves, no declaration named that path.
TypeScript chose `kern-orm/internal`, but TypeScript 6 chose `kern-db/internal` where `kern-db` resolves, which the declarations of a package that requires only `kern-orm` must not name.
Revisit the exports of the root when TypeScript 7 becomes the minimum version, also checking `moduleResolution: "bundler"`.

## Every type at the root

The root of `kern-orm` could export every type, without a second entry point and a banner.
An editor then offers 340 types, of which users write about a hundred, and nothing tells the contract.

## `@internal` tags

A tag in the JSDoc of a type could tell that it is not a contract.
An editor would still offer the type, an emitted declaration would not show that it relies on it, and each of more than 200 types would need the tag.

## `bun build` instead of tsdown

`bun build` of Bun 1.5 keeps `export type {} from "./internal"` of the sources, so it needs no banner.
It writes a declaration for each source file, so TypeScript names 18 more types that tsdown hides in its bundle, and `kern-orm` cannot use either of its modes yet:

- `--library` writes the manifest to publish into `dist`, while `changesets-release` rejects `publishConfig.directory`.
- `--dts` with the manifest of the package wrote `export type` for the values that `kern-orm/db` re-exports from `kern-db`.

Revisit the banner when tsdown keeps the import or the packages move to another bundler.
