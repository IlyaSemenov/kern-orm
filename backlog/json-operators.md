# More JSON operators

Operators of JSON beyond `get`, `getText`, `isJsonNull`, `contains`, `set`, and `remove`.

- Set a property to a SQL expression, such as another column: `to_jsonb` follows the SQL type, such as a number for `numeric`, while types tell only the decoded value.
- Insert an element into an array at an index, as `jsonInsert` of Orchid ORM 1.78.47 does ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/operators.ts#L560-L599)).
- Read values by a JSON path, such as `jsonb_path_query_first`, as Orchid ORM has it ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/json.md)): the path is a string that types do not check.
- Read a property whose key is a column of the row or another expression rather than a constant.
- For each operator, test SQL `NULL`, the JSON `null`, and a missing key apart.
- Test the keys of an object with `?`, `?|`, and `?&`, and whether a value is contained in another one with `<@`.
