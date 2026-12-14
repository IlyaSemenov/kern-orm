# Shorter pagination cursors

[`@kern-orm/pagination`](../docs/orm/extensions/pagination.md) encodes each cursor as `[1, reverse, { columnKey: text, ... }]` in base64url.
Repeating the column keys in every cursor lengthens URLs and exposes names from the schema.

Introduce a token version with an array of values in query sort order.
Derive the positions from the query and check the array length before constructing the anchor.
Define how many positions a rank of `NULL` followed by its column takes.

- Checking the length alone loses the ability to reject a different set of column keys of the same size.
  Decide whether to retain that check with a compact identifier or document the weaker validation.
- Should the decoder accept version 1 links issued by applications using the published 0.1.0 release?
  Weigh the lifetime of those URLs against maintaining two formats.
- Can the direction flag and `NULL` take less space while keeping decoding unambiguous and base64url canonical?

Measure the savings on representative URLs, test both directions, malformed tokens and noncanonical encodings, update the pagination guide and add a changeset.
