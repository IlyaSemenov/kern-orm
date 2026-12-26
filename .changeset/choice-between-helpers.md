---
"kern-orm": minor
---

Types tell apart helpers with different effects, so some assignments and choices between them no longer compile, such as `db.form.use(single ? firstForm : allForms)`; choose in a callback instead, as in `use(form => (single ? form.use(firstForm) : form.use(allForms)))`.
