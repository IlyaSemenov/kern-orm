---
"kern-db": minor
"kern-orm": minor
---

With `postgresJsConnection`, `sql.begin` now commits the remaining changes when you catch the rejection of a nested transaction that rolled back a failed statement; the connection of another client can allow the same by the new optional `openSavepoint` of `ExternalConnection`.
