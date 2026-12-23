# `map` of a query of values

`map` converts each row of a query, whether the row is a record or a value, such as of `get`, `pluck`, or an aggregate method.

```ts
db.form.select("id", "name").map(toView)
db.form.pluck("name").map(slugify)
db.form.where({ name: "Survey" }).take().get("name").optional().map(slugify)
```

For one value of a row that is never missing, such as of `count` without groups, `map` and `transform` give the same result, so users have two ways to write one conversion.

- Alternative: `map` only of records, and `transform` for values.
  - It leaves one way to convert one value.
  - `transform` receives `undefined` or `null` of a missing row, so its callback has to handle it, whereas `map` skips it:

    ```ts
    name.transform(value => (value === undefined ? undefined : slugify(value)))
    ```

  - `transform` ends the methods that choose the rows, so a query of converted values could not be filtered, sorted, or paginated after it.
- Alternative: `map` of records and of `pluck`, and `transform` for one value.
  - It keeps the methods that choose the rows for a list of values, but not for one value, whose missing row still reaches the callback of `transform`.
  - `take` turns a list of values into one value, so `map` would apply before `take` but not after it.
