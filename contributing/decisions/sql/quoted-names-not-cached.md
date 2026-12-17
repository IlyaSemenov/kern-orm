# Quoted names not cached

`quoteIdentifier` quotes a name on every call and escapes its quotes only when it has any:

```ts
function quoteIdentifier(name: string): string {
  return `"${name.includes('"') ? name.replaceAll('"', '""') : name}"`
}
```

It takes `db.$compile` of a select of a few columns, an insert of one record, with or without an update on conflict, and an update 22 to 34% less time on Node.js 24.18 and 10 to 22% less on Bun 1.4.5 than calling `replaceAll` for every name ([benchmark](../../../benchmarks/runtime/preparation.bench.ts)).

The alternatives:

- A `Map` of quoted names, shared by all statements, is faster: with the chosen design, the same scenarios take 12 to 22% longer on Node.js and 3 to 12% longer on Bun than with a `Map`.
  But that is a fraction of a microsecond of a statement, and names may come at runtime, such as a PostgreSQL schema of each tenant, a name of `identifier`, or a channel of `LISTEN`, so an unbounded `Map` would leak memory, and a bounded one needs a rule of what it drops.
- The quoted name kept on a column or a table would not leak, since the declarations are as many as the application has.
  But declarations would hold SQL text, which only the compiler builds otherwise, and the aliases of sources and the names of projections, which make up most of the names of a select, would still be quoted on every call.
