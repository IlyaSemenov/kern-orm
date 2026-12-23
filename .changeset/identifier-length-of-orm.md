---
"kern-orm": minor
---

Add `checkIdentifierLength` to `kern-orm/db/builder`, which rejects a name longer than 63 bytes in UTF-8, and `truncateIdentifier`, which returns the longest prefix of a name that fits that limit.
