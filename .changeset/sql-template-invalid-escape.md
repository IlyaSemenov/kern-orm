---
"kern-db": patch
"kern-orm": patch
---

Throw on an invalid escape sequence, such as `\x` without hex digits, in the SQL templates of `kern-db`, such as `sql` and `database.query`.
