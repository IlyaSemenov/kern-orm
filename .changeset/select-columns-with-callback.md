---
"kern-orm": minor
---

Support columns and a callback in one `select`, such as `db.form.select("id", "name", form => ({ fields: form.fields.select("label") }))`.
