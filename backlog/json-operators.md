# More JSON operators

Operators of JSON beyond `get`, `getText`, `isJsonNull`, `contains`, `containedIn`, the tests of keys, `set`, and `remove`.

- Read a property whose key is a column of the row or another expression rather than a constant.
  kern-jobs claims jobs with settings by task in a JSON parameter, such as the lease in seconds, and reads the setting of the task of each job in `sql`:

  ```ts
  sql`(${param(t.jsonb, leases)} ->> ${job.task})::float8`
  // With a key that is an expression:
  cast(param(t.jsonb.of<Record<string, number>>(), leases).getText(job.task), t.doublePrecision)
  ```

- Set a property to a SQL expression, such as another column: `to_jsonb` follows the SQL type, such as a number for `numeric`, while types tell only the decoded value.
- Insert an element into an array at an index, as `jsonInsert` of Orchid ORM 1.78.47 does ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/operators.ts#L560-L599)).
- Read values by a JSON path, such as `jsonb_path_query_first`, as Orchid ORM has it ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/json.md)): the path is a string that types do not check.
- Check an expression operand of `contains` and `containedIn` by the JSON that it stores: types compare its decoded values, so for a type of `transform` that decodes to another shape, they reject the column itself as an operand, and accept a column whose decoded values alone fit.
- For each operator, test SQL `NULL`, the JSON `null`, and a missing key apart.
