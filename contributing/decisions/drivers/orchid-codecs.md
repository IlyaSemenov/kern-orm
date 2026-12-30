# Reusing Orchid's postgres.js codecs

With `postgresJsCodecs`, the Orchid adapter serializes parameters and parses results with the serializer and parser registries of the configured postgres.js 4 client that runs the statement.
For an external transaction, it uses the result parsers of its own pool, because it does not know the external client.
postgres.js serializes the parameters of an Orchid statement by the types that PostgreSQL resolves for them ([decision](orchid-values.md)), and the adapter parses the text results of Kern by their result column OIDs.

A handwritten set of codecs could avoid retaining a postgres.js client when Kern uses node-postgres.
It would also need to duplicate Orchid's interval and timestamp representations, postgres.js's array escaping and delimiters, database-defined arrays and domains, and application codecs.
Reusing the configured registries keeps those rules in their existing implementation, at the cost of depending on when that client loads the types of the database and constraining these codecs to postgres.js 4.

Even a result's OID cannot identify the type of a parameter: `SELECT ($1::jsonb)->>0` returns text.
