---
"kern-orm": minor
---

Add `after` and `before`, which keep the rows after or before the values of the sort columns of a query, such as `db.form.orderBy("name", "id").after(lastForm).limit(20).select("id", "name")` for the page after the last record of the previous one.
