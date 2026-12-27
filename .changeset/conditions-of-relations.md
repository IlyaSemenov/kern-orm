---
"kern-orm": minor
---

Declare a condition on a relation with the `where` option of `one`, `many`, and `through`, such as `one(message, { from: "id", to: "formId", where: { kind: "thanks" } })`.
