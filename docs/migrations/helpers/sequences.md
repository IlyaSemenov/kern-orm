# Sequences

Create a sequence with its options, and drop it with the same arguments:

```ts
createSequence("invoice_number", { start: 1000 })
```

- `createSequence(name, options)` and `dropSequence` with the same arguments; the options are `type`, `increment`, `minValue`, `maxValue`, `start`, `cache`, and `cycle`.
- `renameSequence(from, to)`.
- `changeSequence(name, from, to)`.

Rolling back a dropped sequence creates it again from its `start` rather than from its current value.
