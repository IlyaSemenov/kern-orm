# Key of the marker of a helper

In types, the record that the callback of a helper receives has the marker of the fields selected before the helper under the well-known symbol `Symbol.isConcatSpreadable`, a key that declarations name without an import, so a module can export a helper whose `map` puts the record anywhere in its result:

```ts
export const withForm = defineHelper(db.form, form =>
  form.select("name").map(row => ({ form: row, byName: new Map([[row.name, row]]) })),
)
// In the declaration:
// form: { readonly [Symbol.isConcatSpreadable]: HelperFieldKeys<"name">; name: string }
```

The key adds no instantiations to any [benchmark of types](../../../benchmarks/types/queries.bench.ts).
But its name tells nothing about helpers where an editor shows the type of the record, and an editor suggests `Symbol` among its fields.

JavaScript also gives the symbol a meaning of its own, for the `concat` method of arrays, with which the marker collides in types:

```ts
// The type of the result lacks the property that the callback itself puts under the key:
form.select("name").map(({ name }) => ({ 0: name, length: 1, [Symbol.isConcatSpreadable]: true }))

// Types reject a function whose constraint has the property:
declare function join<T extends { [Symbol.isConcatSpreadable]?: boolean }>(row: T): T
form.select("name").map(row => join(row))
```

Both take code that makes a record of a query an argument that `concat` spreads, which an application has no reason to write.
Telling the marker by its value would keep the property of the first one, but a function that converts every field of the record changes the value of the marker as well, which would then stay in the type of the result.

- A symbol that the package declares globally in types is the closest alternative:

  ```ts
  declare global {
    interface KernOrmTypeKeys {
      readonly helperFields: unique symbol
    }
    var KernOrmTypeKeys: KernOrmTypeKeys
  }
  ```

  It names the marker by what it is, and collides with no property of an application.
  It works as well as the well-known symbol: the repository type-checks in both supported versions of TypeScript, no benchmark of types changes, declarations name the key without an import in the module, since the import of the type of its value loads the global one, and two copies of the package in one program have the same key.
  But the global types of every consumer would have a value that does not exist at runtime, so that `KernOrmTypeKeys.helperFields` type-checks and throws a `ReferenceError`, and it would be the only global declaration of the packages.
  Neither design has a cost that an application meets in practice, so the choice is between a clear name for authors of helpers and no global declaration for every consumer.
  A collision in the code of an application would speak for this alternative, and the key can still change then: outside of the package, only the declarations that consumers emit name it.
  A key for another marker would not, until there is one.

  The same symbol as a member of `Symbol`, such as `Symbol.kernHelperFields`, would add the value to a built-in object instead.

- A unique symbol of the package would name the marker by what it is, and editors would not suggest it.
  But TypeScript names it in a declaration that spells out the fields of the record only where the module imports it, and otherwise reports TS4023; with `noUnusedLocals`, an import that only the declaration uses is an error.
  Replacing each nested record with a named interface in the effect of the helper would hide the symbol, at the cost of a recursion over every result of `map` in a helper, which does not reach a record inside a type without a rule of its own, such as a class of the application.

- A string key, such as `"~helper"`, needs neither an import nor a recursion.
  But types take it for a field of the record: the values of `Object.values(row)` would include the marker in their type, and a function of `Record<string, string>` would reject a record of strings.

Neither the well-known symbol nor the global one lets a module export a helper whose `map` puts inside its result what a generic function makes of the record with a mapped type over other keys than `keyof T` alone, such as `{ [K in keyof T | keyof F]: ... }`: TypeScript then keeps the key without the declaration to name it by, and reports TS4118.
