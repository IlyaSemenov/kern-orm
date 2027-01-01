# `"*"`, column keys, and a callback in `select`

`select` of queries and mutations takes column keys, `"*"` at any place among them, and a last callback in one call.
Its overloads first take the common calls of one kind of argument, then the combined ones, and the last two improve error messages:

```ts
db.form.select("id", "name", form => ({
  fields: form.fields.select("label"),
}))

// Chosen, in this order
select(all: "*")
select<const Keys extends readonly ("*" extends Key ? never : Key)[]>(...keys: Keys)
select<Sel extends Selection>(callback: (columns: Columns) => Sel)
select<const Keys extends readonly ("*" | Key)[], Sel extends Selection>(
  ...args: [...keys: Keys, callback: (columns: Columns) => Sel]
)
select<const Keys extends readonly ("*" | Key)[]>(...keys: Keys)
// Overloads for errors
select<const Keys extends readonly ("*" | Key)[]>(
  ...args: [...keys: Keys, last: "*" | Key | (Callback & AmbiguousSelection)]
): never
select<Sel extends Selection>(callback: (columns: Columns) => Sel)
```

A column key before a callback takes 462 instantiations, compared with 504 for a call of the key followed by one of the callback ([benchmark](../../../benchmarks/types/queries.bench.ts)).

TypeScript reports the error of the last overload that takes as many arguments:

- Without the overload of `AmbiguousSelection`, an unknown last key of a call of keys alone, such as `select("id", "nmae")`, is reported as not a callback instead of with the columns of the table.
  No callback has the type `AmbiguousSelection`; with `Callback` alone, the overload would take a last argument that may be a key or a callback, whose fields its type does not tell.
- Without the repeated overload of a callback, a wrong field of a callback alone, such as `title: 1`, is reported at the whole callback.

Without both, declarations and editors show two fewer overloads.

- Inferring all arguments as one tuple, `const Args extends readonly [...Key[], Callback]`, also takes a union of lists of keys before a callback, such as `[] | ["id"]`, which the chosen overload rejects.
  But TypeScript does not infer the type parameters of a generic callback, such as `<T>(columns: { label: T }) => ({ label: columns.label })`, so the query lacks its fields and its relations in types.
- The overload placed before that of a callback alone needs no repeated overload for the error of a callback, but TypeScript then tries it for a callback alone.
  In the form of one tuple, 23 benchmarks take more instantiations, up to 89%, or up to 47% when it excludes a tuple of a callback alone.

## Keys beside `"*"`

`"*"` leaves [computed columns](../schemas/computed-columns.md) out, so the keys beside it add them, as in `select("*", "kind")`.

`select` takes any key beside `"*"`, even one of a column of the database, which `"*"` already selects, so that `select("*", "id")` means what `select("*").select("id")` does, and a computed column can become a column of the database without a change of the queries that name it.
Taking only the keys of computed columns would report a needless key, and let editors suggest only the useful ones.

`"*"` can be at any place, and no column of a table or a view can have it as its key, so that it means the same in every list of keys, also in one chosen at runtime.

- Taking `"*"` only as the first argument would give it a different meaning elsewhere and rule out a first argument that may be `"*"` or a column name.
- The types of the keys beside `"*"` leave out the declared columns of the database, which a key chosen at runtime would otherwise make possibly `undefined`, so that `from` rejects the query.
  They keep a key of an index signature, whose columns `"*"` does not guarantee.

## Cost of the result type

The overload for column names alone can skip the check for `"*"` in the result when the keys of the source exclude it.
If the source has a string index signature or a field named `"*"`, the overload for mixed lists handles even a list of names alone.
Otherwise `select("*", "kind")` could pick a field named `"*"` and miss the other columns.

Checking the keys of the source in the overload saves instantiations on ordinary selections at the cost of more on mixed lists.
The [first query with six levels of relations](../../../benchmarks/types/first-use.bench.ts) and [two calls of `select`](../../../benchmarks/types/queries.bench.ts) give these counts with TypeScript 7.

| Overload for column names                     | First query | `select("id", "name")` | `select("*", "kind")` |
| --------------------------------------------- | ----------: | ---------------------: | --------------------: |
| Check the keys of the source                  |       7,109 |                    182 |                   606 |
| Also exclude index signatures                 |       7,268 |                    168 |                   633 |
| Check for `"*"` in the record and field types |       8,092 |                    189 |                   478 |
| Omit the overload                             |       9,636 |                    218 |                   434 |

An index signature can cover a computed column of another type, so a key of the signature can select either type.
Both overloads check the keys of the selection for index signatures.
Excluding index signatures from the overload for column names would save 14 instantiations for two column names, but TypeScript would have to check every column of the source, even to select one.

The overload for mixed lists also handles a table given by a type parameter, whose keys might include `"*"`.
For a list such as `["title"]`, only the list needs narrowing to column names.
A condition on the whole record or on the types of all selected fields would leave TypeScript unable to read `title` or to find its operators in `having`.

When the previous record has no fields to replace, the merge only normalizes numeric keys and allows missing values for index signatures.
The full merge would take 279 instantiations for two column names.
Within one call, a column selected both by `"*"` and by name has the same value type either way, so the record is the intersection of the two selections.
An index signature can cover fields of other types and needs the full merge, which would take 978 instantiations for `select("*", "kind")` on a table with only named columns.
