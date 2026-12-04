# Raw SQL operands

A raw SQL fragment can supply a SQL operand wherever the surrounding operation provides everything needed to encode parameters and decode the result.
For example, a fragment `` sql`now()` `` can set two timestamp columns whose types read their values as a string and a `Date`.
PostgreSQL checks each assignment.
Selecting the fragment itself requires a type, such as `` sql(t.timestamptz)`now()` ``.
The type supplies operators and decoding without adding a SQL cast.

`assumeNotNull()` trusts the caller's assertion that the fragment always produces a value other than `NULL`.
This unchecked assertion is independent of the JavaScript representation of that value.
For example, the same ``sql`now()`.assumeNotNull()`` can serve as the fallback in `coalesce` for timestamp columns read as strings or as dates.
`sql(type)` would require choosing one representation for the fallback.

A TypeScript type argument on raw SQL would let a helper promise a Boolean condition or numeric operand, catching some accidental uses when composing expressions.
Kysely and Drizzle ORM take such a type argument ([comparison](../../comparison/expressions.md#types-of-sql-fragments)).
That promise cannot be checked against the text and does not provide a decoder.
It also couples a reusable assignment to the JavaScript representation of its destination and makes the type of a fragment depend on where TypeScript infers it.

For operands with a type, checking their JavaScript types catches common mistakes such as assigning a numeric expression to a timestamp column.
It can reject compatible SQL expressions with different JavaScript representations and accept incompatible SQL types that both decode to a string.
Wrapping an expression in a raw fragment leaves compatibility at that use to PostgreSQL.
