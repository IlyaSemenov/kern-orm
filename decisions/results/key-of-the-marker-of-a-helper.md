# Key of the marker of a helper

In types, the record that the callback of a helper receives has the marker of the fields selected before the helper under the well-known symbol `Symbol.isConcatSpreadable`, a key that declarations name without an import, so a module can export a helper whose `map` puts the record anywhere in its result:

```ts
export const withForm = defineHelper(db.form, form =>
  form.select("name").map(row => ({ form: row, byName: new Map([[row.name, row]]) })),
)
// In the declaration:
// form: { readonly [Symbol.isConcatSpreadable]: HelperFieldKeys<"name">; name: string }
```

The key adds no instantiations to any [benchmark of types](../../benchmarks/types/queries.bench.ts).
But its name tells nothing about helpers, an editor suggests `Symbol` among the fields of the record, and types drop a property that the callback itself puts under the key in its result.

- A unique symbol of the package would name the marker by what it is, and editors would not suggest it.
  But TypeScript names it in a declaration that spells out the fields of the record only where the module imports it, and otherwise reports TS4023; with `noUnusedLocals`, an import that only the declaration uses is an error.
  Replacing each nested record with a named interface in the effect of the helper would hide the symbol, at the cost of a recursion over every result of `map` in a helper, which does not reach a record inside a type without a rule of its own, such as a class of the application.

- A symbol that the package declares globally in types, such as `Symbol.kernHelperFields`, would name the marker and need no import.
  But the global types of every consumer would have a value that does not exist at runtime.

- A string key, such as `"~helper"`, needs neither an import nor a recursion.
  But types take it for a field of the record: the values of `Object.values(row)` would include the marker in their type, and a function of `Record<string, string>` would reject a record of strings.
