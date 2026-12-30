# Names of the relations of a query

An extension that takes a query of any table, such as an adapter of GraphQL, needs the names of the relations of its table at runtime, to tell them from columns, and in types, to reject a misspelled name that its user gives.

`relationNamesOf(query)` returns the names as `string[]`, and `RelationNameOf<Q>` types the names that a caller gives:

```ts
function defineResource<Q extends AnySelectQuery>(query: Q, allowed: RelationNameOf<Q>[]) {
  const names = relationNamesOf(query)
  // ...
}
```

## An array of the names in the type of the query

`relationNamesOf(db.post)` could return `("author" | "tags")[]`, so that its names index an object by relation without a check.

A query whose schema defines more relations of the table is also a query of the schema without them, so that code shared by several schemas takes the queries of each.
The array would then have names that its type excludes, and this code would compile and throw for `extended.post`, whose schema adds `comments` to `blog`:

```ts
const labels = { author: "Author", tags: "Tags" }

function listLabels(query: typeof blog.post) {
  return relationNamesOf(query).map(name => labels[name].toUpperCase())
}

listLabels(extended.post)
```

The callback of a helper receives such queries too, and a query typed as one without relations would give a `never[]` that is not empty.

`Object.keys` returns `string[]` for the same reason.

`RelationNameOf` checks the names that a caller gives only against the type of the query, so a function that needs the relations at runtime looks for them in `relationNamesOf`.
A query typed as a union of queries may lack the relations of the other members, and the callback of a helper may receive a query without relations that the helper does not select.

## A record of the relations

A function could return the relations by name with their targets and kinds, as `query.table.columns` gives the columns.
It would make the descriptors of relations a public contract, while telling relations from columns needs only their names.
Such a function can be added beside `relationNamesOf` once an extension needs the targets.

## The query of a relation

An extension that takes a callback with the query of a relation, such as to filter the related records of a field of GraphQL, types it with `RelatedQueryOf<Q, Name>`.

A type of all the references that the callback of `select` receives would give this query by the name of the relation too.
It would also make the shape of the references a contract of extensions, including `$through` and `$joined`, while such an extension needs only the query of one relation.
It can be added once an extension passes on the references themselves.
