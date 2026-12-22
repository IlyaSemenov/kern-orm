---
"kern-db": minor
"kern-orm": minor
---

Add `wrapTestWithCommits` and `getCommitTestDriver` to `createTestHelpers` to test what concurrent transactions do to each other: each test declared with `wrapTestWithCommits` runs in a new copy of a prepared database, where its transactions commit on connections of their own.
