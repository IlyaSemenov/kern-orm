# Arguments of the callback of `map`

Like a callback of `Array.map`, the callback of `map` receives the row, its index, and the array of rows.

```ts
db.form.select("name").map((form, index, forms) => `${index + 1} of ${forms.length}: ${form.name}`)
```

Users know `map` from arrays, so a function written for `Array.map` should work on a query too.

- Alternative: the row alone, with `transform(forms => forms.map(...))` for the index.
  - It takes a function with another second parameter without a wrapper, such as `map(parseInt)`, whose radix becomes the index with the chosen design.
    TypeScript accepts `parseInt`, since its optional radix is a number.
  - `transform` ends the methods that choose the rows, so a helper that numbers its records could not be filtered or paginated after it.
- Alternative: the row and its index.
  - Several `map` could run in one pass over the rows and convert the array in place, whereas the array of the rows requires a pass and a new array for each `map`, and an array of one row for a query of one row.
    With the chosen design, decoding 1000 records of one text column with one `map` takes about 5% longer on Node.js and 15% less on Bun than converting the array in place without the index ([benchmark](../../../benchmarks/runtime/decoding.bench.ts)).
  - It leaves out one argument of `Array.map`, so a function that reads its neighbors, such as the previous row, would fail on a query only.
- Alternative: calling `Array.map` itself, with the chosen arguments, rather than a loop over a copy of the array.
  - It also skips an element that the callback removes from the array and leaves a hole in the result, whereas the loop calls the callback with `undefined`; no known use of a query removes elements.
  - It takes about 11% longer than the loop on Node.js and 4% longer on Bun in the same benchmark.
