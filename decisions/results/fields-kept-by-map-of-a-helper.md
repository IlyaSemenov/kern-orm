# Fields kept by `map` of a helper

Types tell whether `map` of a helper keeps the fields selected before the helper by what its callback returns: a record that keeps the marker of the input fields, such as through a spread, extends the record, and any other result replaces it.

```ts
const withSlug = defineHelper(db.form, form =>
  form.select("name").map(row => ({ ...row, slug: slugify(row.name) })),
)

const forms = await db.form.select("id").use(withSlug)
// { id: string; name: string; slug: string }[]

// The callback that removes `name`, also when selected before the helper:
// ({ name, ...row }) => ({ ...row, slug: slugify(name) })
```

The marker tells only that a result derives from the record, so types follow the fields that the helper knows, which it has selected or an earlier `map` has given, and take the other fields of the query for kept as they are.
Where the keys do not tell whether a field of the query stays, types leave it out or make it optional rather than promise it: a record may have a field that its type lacks, but not lack one that its type has.
TypeScript does not tell a callback that removes or converts a field that the helper does not know, such as with `omit(row, "id")` or a serializer of every `Date`, so types then promise the field as the query selected it.

- A method that adds the fields that its callback returns needs no reading of types, since it merges them itself, and costs nothing in `map`:

  ```ts
  form.select("name").mapFields(row => ({ slug: slugify(row.name) }))
  ```

  It leaves the type of a spread in `map` wrong in helpers, cannot remove a field, and is a second way to write what `map` does in a query.
  It takes the fields unknown to the helper for unchanged as well, such as when its callback returns the record converted by a generic function.

- Keys of the mapped fields kept in the marker of the result, rather than in the `fieldTypes` part of the state, make the result of `map` a conditional type: a function generic over the state cannot read it, and its declarations name the marker, which modules cannot import.

- `map` that always replaces the record in types costs nothing either, but a helper can then add no field computed in code to the fields that its caller selects.

- Telling the keys that every result of an earlier `map` gives from those that only some of its results give makes a field of the query optional, rather than left out, where a later result lacks a key of the second kind:

  ```ts
  form.map(row => (featured ? { ...row, slug: "featured" } : row)).map(row => ({ ...row, rank: 1 }))
  // After a query that selects `slug` as a number:
  // { slug: string; rank: number } | { slug?: number; rank: number }, rather than
  // { slug: string; rank: number } | { rank: number }
  ```

  It adds about 40% to the instantiations of the first use of a helper whose `map` keeps the fields, for a field that one `map` gives only in some rows, under the key of a field of the query, before another `map`.

- A search for the marker inside every result of `map`, such as in a record wrapped in an object or an array, keeps the fields of the query when a later `map` takes the record out, rather than dropping them, at the cost of a recursion over every result of `map` in a helper, for a helper that wraps a record only to take it out again.

- The choice adds about 0.5% to the instantiations of a query of `map`, 9% to a helper whose `map` replaces the record, and, for one whose `map` keeps its fields, about 70% to its first use and about 220 instantiations to each further one, such as 29% for a query of two columns ([benchmark](../../benchmarks/types/queries.bench.ts)).
