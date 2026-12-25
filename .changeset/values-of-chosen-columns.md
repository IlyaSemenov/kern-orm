---
"kern-orm": patch
---

Fix types accepting a value that fits only one of the tables, columns, or expressions chosen by a condition, such as `matches({ value: flag ? form.name : form.published }, { value: "false" })`.
