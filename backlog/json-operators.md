# More JSON operators

Operators of JSON beyond `get`, `getText`, `isJsonNull`, and `contains`.

- Read a property as a number, a date, or a Boolean value, such as `(config ->> 'limit')::integer`, without a `sql` fragment: decide the name, such as `getText("limit").cast(t.integer)`, which would convert any expression.
- Change a property in an update, such as `jsonSet`, `jsonInsert`, and `jsonRemove` of Orchid ORM 1.78.47 ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/operators.ts#L506-L620)).
- Read values by a JSON path, such as `jsonb_path_query_first`, as Orchid ORM has it ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/json.md)): the path is a string that types do not check.
- Read a property whose key is a column of the row or another expression rather than a constant.
- For each operator, test SQL `NULL`, the JSON `null`, and a missing key apart, and that a change of one property keeps concurrent changes of the others.
- Test the keys of an object with `?`, `?|`, and `?&`, and whether a value is contained in another one with `<@`.
