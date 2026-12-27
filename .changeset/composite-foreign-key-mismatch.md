---
"kern-orm": patch
---

Fix `findSchemaMismatches` reporting a missing foreign key of a required relation when a foreign key of more columns, such as `(project_id, status_id)` for a relation from `status_id`, already guarantees the related record.
