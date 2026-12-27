---
"kern-orm": patch
---

Fix `one` rejecting a conditional choice between `required: true` and `required: false`, and inferring `required` as `false` when one branch sets it to `true` and the other omits it.
