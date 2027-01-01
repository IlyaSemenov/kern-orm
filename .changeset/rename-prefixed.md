---
"kern-migrations": minor
---

Add the `renamePrefixed` option of `renameTable`, which also renames the constraints, indexes, sequences, and extended statistics whose names start with the name of the table and `_`.
