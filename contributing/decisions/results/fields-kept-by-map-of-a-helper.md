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
Nor do types tell the record of the helper from one of another query whose marker lists the same keys, such as a record in a `Map` in the rows of a nested query of another helper, so they then promise the fields of the query that this record lacks.

A field that the helper adds only under a condition keeps the type that the helper gives in the callback of a later `map`, although the record may have a field of the query of another type under the same key when the condition is false.
A stricter type would reject correct helpers, so the author of the helper avoids the collision by giving the key in every record.

- A method that adds the fields that its callback returns needs no reading of types, since it merges them itself, and costs nothing in `map`:

  ```ts
  form.select("name").mapFields(row => ({ slug: slugify(row.name) }))
  ```

  It leaves the type of a spread in `map` wrong in helpers, cannot remove a field, and is a second way to write what `map` does in a query.
  It takes the fields unknown to the helper for unchanged as well, such as when its callback returns the record converted by a generic function.

- Keys of the mapped fields kept in the marker of the result, rather than in the `fieldTypes` part of the state, make the result of `map` a conditional type, which a function generic over the state cannot read.

- `map` that always replaces the record in types costs nothing either, but a helper can then add no field computed in code to the fields that its caller selects.

- Telling the keys that every result of an earlier `map` gives from those that only some of its results give makes a field of the query optional, rather than left out, where a later result lacks a key of the second kind:

  ```ts
  form.map(row => (featured ? { ...row, slug: "featured" } : row)).map(row => ({ ...row, rank: 1 }))
  // After a query that selects `slug` as a number:
  // { slug: string; rank: number } | { slug?: number; rank: number }, rather than
  // { slug: string; rank: number } | { rank: number }
  ```

  It adds about 40% to the instantiations of the first use of a helper whose `map` keeps the fields, for a field that one `map` gives only in some rows, under the key of a field of the query, before another `map`.

- `unknown` as the type of a field that the helper gives only in some records, in the callback of a later `map`, tells that the record may instead have the field of the query under the same key:

  ```ts
  const withSlug = defineHelper(db.form, query =>
    query
      .map(row => ({ ...row, ...(featured ? { slug: "featured" } : undefined) }))
      .map(row => ({ ...row, label: row.slug?.toUpperCase() })),
  )

  // The callback fails on the numeric `slug` where `featured` is false:
  await db.form
    .select(form => ({
      slug: form.fields.count(),
    }))
    .use(withSlug)
  ```

  It rejects this helper for every query, although it fails only on one that selects another type under the same key.
  It would also have to cover a field that `select` gives under a condition, and `"slug" in row` where only some results have the key.
  TypeScript has the same gap outside of queries: a value of `{ id: number; slug: number }` passes as `{ id: number }`, and then as `{ id: number; slug?: string }`.

- Rejecting only the queries that select another type under such a key, where the helper is applied, needs a part of the state that collects the types of these fields, since the result of the helper does not tell them, and also rejects a helper whose callback does not read the field.

- A search for the marker inside every result of `map`, such as in a record wrapped in an object or an array, keeps the fields of the query when a later `map` takes the record out, rather than dropping them, at the cost of a recursion over every result of `map` in a helper, for a helper that wraps a record only to take it out again.

- A type of the origin of the record would tell the record of the helper from that of another query also where their markers list the same keys: the callback of `defineHelper` is generic over an origin that the marker carries, and a result keeps the record where it has the origin of the input, while the record of another helper has the origin `unknown`.

  ```ts
  function defineHelper<
    F extends <Origin>(query: Query<HelperState<Origin>>, ...args: never[]) => Query<State>,
  >(table: Table, helper: F): Helper<ResultOfCallback<F>, KeepsOrigin<F>, ArgsOf<F>>
  ```

  A reduced model of it type-checks in both supported versions of TypeScript, also for a record taken out of a `Map` and with inferred further arguments of the helper.
  Its cost in kern-orm is not measured: `defineHelper` would infer the whole callback rather than its result and arguments, and every callback would become generic, also one that only filters.
  It tells whether all results with the marker keep the record rather than which of them do, takes a nested query of the query of the helper itself for the record, and gives no origin to a record that comes through the result of another helper, for which types would need the same fallback as they have by the keys.

- The choice adds about 0.5% to the instantiations of a query of `map`, 9% to a helper whose `map` replaces the record, and, for one whose `map` keeps its fields, about 80% to its first use and about 250 instantiations to each further one, such as 29% for a query of two columns ([benchmark](../../../benchmarks/types/queries.bench.ts)).
