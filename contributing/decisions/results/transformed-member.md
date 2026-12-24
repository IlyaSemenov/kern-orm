# The marker of a query of `transform`

A query of `transform` has a type-only member keyed by the local symbol `transformed`.
TypeScript can rule out a `SelectQuery` by the missing member without comparing their states.

- Without it, the first unbound query that a consumer executes takes about 3.7% more instantiations, and the first query of a deep relation graph about 5.4% more ([benchmark](../../../benchmarks/types/first-use.bench.ts)).
