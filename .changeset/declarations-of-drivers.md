---
"kern-db": patch
"kern-orm": patch
---

Fix TypeScript errors when emitting the declarations of a module that imports only the entry point of a driver or of tests, such as `kern-db/postgres-js` or `kern-orm/testing`.
