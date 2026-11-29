---
"kern-orm": minor
---

**Breaking:** A column reused from another table or view, such as `field.columns.formId`, is now named by its key in the new declaration instead of keeping its name; call `columnName()` on it to set the name.
