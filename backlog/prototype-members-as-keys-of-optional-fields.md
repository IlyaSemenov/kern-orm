# Members of `Object.prototype` as keys of optional fields

An optional field of a dynamically selected column whose key names a member of `Object.prototype`, such as `toString`, reads the inherited member when the query does not select it, whereas its type is the value of the column or `undefined` ([queries](../contributing/architecture/queries.md)).

- Records without a prototype would change every record that queries return, such as for `toStrictEqual`, string conversion, and the speed of objects in V8.
- Adding the type of the inherited member to such fields needs another check of every key.

Preliminary decision: keep it as a known limitation, since records without a prototype, a ban of such keys, and wider types of fields each break code that works.
Document that such a field is read after `Object.hasOwn`, or selected under another key.
