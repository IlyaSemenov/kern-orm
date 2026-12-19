# Contract of exported types

Entry points export the types that the inferred types of their values reference, so that a consumer can emit its declarations ([AGENTS.md](../AGENTS.md#scope)).
Nothing tells users which exported types they may write in their code, so after 1.0 a change of any of them would be a breaking change.
Examples are the parts of the query state that `kern-orm` exports: `SelectQueryState`, `QueryState`, `InitialQueryState`, `TableQueryState`, `FoundState`, `FoundKey`, `HelperEffect`, `SelectionState`, `SelectionUses`, `OperandUses`, `ColumnRefs`, and `RelationRefs`.

Planned work changes such types:

- [joins](joins.md) and [unions and common table expressions](unions-and-common-table-expressions.md): a state of sources other than one table;
- [helper effects of their calls](helper-effects-of-their-calls.md) and [helpers of a mutation in types](helpers-of-a-mutation-in-types.md): new parts of the state or of the marker of a helper;
- [relations of conditions in types](relations-of-conditions-in-types.md): relations in the types of expressions and conditions;
- [unions of queries of `find` and `findBy` by different keys](unions-of-queries-of-find-and-findby-by-different-keys.md): a type parameter of `SelectQuery` for the key;
- [singleton tables whose row always exists](singleton-tables-whose-row-always-exists.md): a third state of `TableQueryState`;
- [branded types of columns](branded-types-of-columns.md): brands in public declarations.

Users write other types on purpose, such as `ResultOf` and `RecordOf` of a query, and the signatures of [generic operators](../docs/orm/custom-types.md#generic-operators) with `OperatorSignature`, `OperandOf`, `SqlValueOf`, and `BooleanResult`.
The extensions write types of the state too, such as `SelectQueryState` in `@kern-orm/pagination` and `QueryStateOf` in `@kern-orm/reorder`, and their range of `kern-orm` covers its major line after 1.0 ([extension packages](../contributing/decisions/packages/extension-packages.md)).

- Decide which exported types, and which of their type parameters, are the contract of 1.x, and how the user documentation and the declarations tell the others apart.
- Decide what an extension that writes types of the state may rely on across minor versions of `kern-orm`.
- Decide what a declaration that a library emits from inferred types, such as of a helper, may rely on across minor versions, since it names the types of the state.
- Check the exported types of `kern-db` and `kern-migrations` the same way.
