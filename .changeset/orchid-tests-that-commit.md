---
"@kern-orm/orchid-interop": minor
---

Add `connectToDatabase` to the result of `createOrchidInterop()`, to pass as `connect` to `wrapTestWithCommits`, which fixes two problems of Orchid queries in tests that commit: queries with parameters rejected, and arrays of enums came as text.
