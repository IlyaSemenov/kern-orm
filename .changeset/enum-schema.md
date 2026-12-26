---
"kern-orm": minor
---

Look for an enum named without a schema, such as `t.enum("form_status", values)`, in the PostgreSQL schema of the `Db`, so that `param`, `caseWhen`, and pagination cursors work outside `search_path`; name the schema of an enum kept in another one, such as `"public.form_status"`.
