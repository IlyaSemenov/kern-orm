# Fragments as the SQL of helpers

A helper takes its SQL, such as a definition, a default, or a condition, as a string or a fragment without parameters, and renders a fragment with `sqlText` when it is called:

```ts
addColumn("config", "company_name", {
  definition: "text NOT NULL",
  initialDefault: literal(defaultCompanyName),
})
```

The design gives up one type of SQL in every helper: a definition of `defineView`, `defineFunction`, or `defineTrigger` keeps the text of a fragment, so that its SQL is a string apart from the call that took the fragment.

## Strings alone

Every helper could take SQL as a string alone, which keeps one type of SQL in the helpers and in their definitions.
A value of a variable, such as `defaultCompanyName`, would then need `sqlText(literal(defaultCompanyName))`, where `literal(defaultCompanyName)` says the same; only a value known when the migration is written, such as `Acme`, can be written as SQL with quotes inside quotes, `"'Acme'"`.

## Values of code

An option that takes a value, such as `initialDefault`, could take a value of code, such as a string, and write it with `literal`.
It would read shortest, but a string would mean a value in one option and SQL in another: `"now()"` would be the text `now()` in an option of values and a call of the function in an option of SQL.
