# Column keys before a callback of `select`

`select` of queries and mutations takes a callback after column keys or `"*"` by an overload after that of a callback alone, followed by two overloads that improve error messages.

```ts
db.form.select("id", "name", form => ({
  fields: form.fields.select("label"),
}))

// Chosen, in this order
select(all: "*")
select<const Keys extends readonly Key[]>(...keys: Keys)
select<Sel extends Selection>(callback: (columns: Columns) => Sel)
select<const Keys extends readonly ["*"] | readonly Key[], Sel extends Selection>(
  ...args: [...keys: Keys, callback: (columns: Columns) => Sel]
)
// Overloads for errors
select<const Keys extends readonly Key[]>(...args: [...keys: Keys, last: Key | (Callback & AmbiguousSelection)]): never
select<Sel extends Selection>(callback: (columns: Columns) => Sel)
```

With this order, no [benchmark of types](../../../benchmarks/types/queries.bench.ts) of other calls changes, and a column key before a callback takes 535 instantiations, compared with 570 for a call of the key followed by one of the callback.

TypeScript reports the error of the last overload that takes as many arguments:

- Without the overload of `AmbiguousSelection`, an unknown last key of a call of keys alone, such as `select("id", "nmae")`, is reported as not a callback instead of with the columns of the table.
  No callback has the type `AmbiguousSelection`; with `Callback` alone, the overload would take a last argument that may be a key or a callback, whose fields its type does not tell.
- Without the repeated overload of a callback, a wrong field of a callback alone, such as `title: 1`, is reported at the whole callback.

Without both, declarations and editors show two fewer overloads.

- Inferring all arguments as one tuple, `const Args extends readonly [...Key[], Callback]`, also takes a union of lists of keys before a callback, such as `[] | ["id"]`, which the chosen overload rejects.
  But TypeScript does not infer the type parameters of a generic callback, such as `<T>(columns: { label: T }) => ({ label: columns.label })`, so the query lacks its fields and its relations in types.
- The overload placed before that of a callback alone needs no repeated overload for the error of a callback, but TypeScript then tries it for a callback alone.
  In the form of one tuple, 23 benchmarks take more instantiations, up to 89%, or up to 47% when it excludes a tuple of a callback alone.
