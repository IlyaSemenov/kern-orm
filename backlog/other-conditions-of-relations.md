# Other conditions of relations

[`where` of a relation](../docs/orm/schemas.md#relations-with-a-condition) takes constants of the columns of its target or join table.
Conditions that it does not take:

- A condition on the source table, such as the form of a file link only when `objectType` of the link is `"form"`.
  `where` names the columns of the related table, as in a query of the relation, so this condition needs a name of its own.
  Until then, a query without the condition can relate a link of a record of another table to the form with the same ID.
- Any condition by a callback, such as `where: field => field.position.gt(0)`: for `many`, and for `one` whose columns `to` include a key without it.
  The [decision](../contributing/decisions/schemas/conditions-of-relations.md) tells why the object comes first; the callback can be accepted beside it.

A value of the current context, such as the tenant of the request, belongs to [default scopes](default-scopes.md).
