# Arrays of new types in the Orchid adapter

Add a way to refresh the codecs of database-defined types in `@kern-orm/orchid-interop`, for types that postgres.js did not see when it [loaded them](../contributing/architecture/orchid-interop.md#codecs-of-postgresjs), including those that the current transaction created.
Until then, a value of such an enum reads as usual, while an array of it comes as text, such as `{ready}`.
This also happens in `prepare` of `wrapTestWithCommits`, when postgres.js loaded the types before `migrate` committed the enum.
The tests read its arrays, since their clients load the types later.

This concerns only `postgresJsCodecs`; [Orchid on Bun SQL](orchid-on-bun-sql.md#results) has its own decoding.
