# Several records of a relation `one`

To think about: an error that names the field when a relation `one` finds several records, such as where the database lacks a key that its table declares, instead of the SQLSTATE `21000` of PostgreSQL, such as by `LIMIT 2` and a check in decoding; measure its cost first.

The error stays a `QueryError` with the condition `cardinality_violation`, which `recover` handles, and may only add the name of the field.
So a check in decoding is not an option: it fails after the statement succeeded, outside `recover`.
