---
"@kern-orm/reorder": minor
---

Add `after` and `before` options to `reorder`, which move a record next to another record of the list instead of to an index, and reject with `NeighborNotFoundError` when that record is not in the list.
