# Serializing statement recovery

Adding `recover` to one of two helpers called with `await Promise.all([saveForm(), saveDraft()])` in a transaction should let the other helper continue to run independently.
Today, [statement recovery](../contributing/architecture/queries/execution.md#statement-recovery) uses a nested transaction, so a sibling query that starts during recovery rejects even if the two helpers write to unrelated tables.
Letting that query run immediately would allow a rollback of the form insert to undo the draft.
The existing `catch` keeps its [Promise semantics](../contributing/decisions/queries/statement-recovery.md#a-savepoint-in-catch).

## Preliminary decisions

- Schedule access to the connection in the kern-db transaction coordinator, where ordinary statements and scripts from every schema bound to the database already meet.
  Reserve the recovery turn before sending `SAVEPOINT`, execute the statement once after the savepoint starts, and give up the turn only after `RELEASE` or the complete `ROLLBACK TO` and `RELEASE`.
  Outside a transaction block, recovery can keep executing the statement directly.
- Preserve the ordinary path through the driver when the connection is free of recovery work.
  The [driver contract](../contributing/architecture/drivers.md) orders statements by submission, so a statement already sent before `SAVEPOINT` can finish in that order without the coordinator waiting for its result.
  Ordinary statements held back by recovery can likewise be submitted together in order up to the next recovery, with no savepoints of their own.
- Decode the result, check the predicate, and call the handler in the enclosing context after cleanup.
  Only the eligible error of the statement itself may reach the predicate.
  A handler that returns a query or calls `recover` again submits new work under the same rules as its siblings.
  Holding the turn while awaiting that handler could make it wait for itself.
- Keep explicit nested `$transaction` callbacks fail-fast.
  A callback can await application work that needs the same connection, so queuing callbacks behind one another could deadlock.
  Prefer rejecting a request to open an explicit child immediately if recovery is active or queued at its level.
  Conversely, once an explicit child is reserved, its parent must reject sibling recovery and ordinary statements immediately.
  Operations submitted from inside the child belong to that child.
- Bind each waiter to the level that admitted it and recheck that level before dispatch.
  When a production callback settles, close admission, reject unsent work, and finish or roll back an active savepoint once under the existing [level lifetime rules](../contributing/architecture/transactions.md#levels) before ending the parent.
  A waiter must never resolve a new target in the parent or on the pool.
  If savepoint cleanup fails, the parent becomes rollback-only before another waiter can run, and a cleanup error suppresses any original statement error.
- For an [external transaction](../contributing/architecture/transactions.md#external-transactions), the coordinator can order only the operations routed through its level.
  The owner must keep the transaction open until the call settles and run only one external transaction per physical connection at a time.
  Direct owner SQL can still enter a Kern savepoint.
  A cleanup failure must reach the owner so it can roll back.
  The owner retains responsibility for ending the transaction and releasing the connection.

## Open questions

- Which parts of [`TurnQueue` and `runInTurn`](../packages/db/src/transaction/test-levels/turns.ts) can be shared?
  Synchronous reservation, FIFO handoff, and waking waiters to check a closed level are useful here.
  Setting `level.turns` in production also selects per-statement savepoints, queues nested callbacks, and drains the queue when a test callback resolves.
  How can ordinary submissions keep their synchronous path and pipelining while a waiting recovery still gets its turn?
- How should the ORM request recovery of a compiled statement from kern-db and distinguish a statement error from a savepoint error with the same SQLSTATE?
  Keep the ORM's decoding and error predicates outside the coordinator, and retain the distinction in a test transaction that already wraps ordinary statements.
- Should `ensureTransaction` be allowed to join the enclosing level during internal recovery?
  Joining sends no SQL, but currently checks for an active child.
  Its callback's statements would still need to pass through the scheduler.

## Prospective tests

- Run two helpers with `recover` concurrently.
  Make one violate a unique constraint and verify on PostgreSQL that the other write commits.
  Mix recovery with an ordinary write in both submission orders, and check the SQL order with a controlled driver, including a script submitted during rollback.
  With only ordinary statements, verify both reach the driver before the first resolves.
- Return a query directly from a handler and await a second recovery inside a handler while a sibling is waiting.
  Check that a decoding error leaves a successful write intact and that savepoint errors, serialization failures, and deadlocks bypass the predicate.
- Exercise both orders of an explicit child and recovery, including a pending recovery behind an active one.
  Assert immediate rejection of conflicting operations and successful recovery inside the explicit child itself.
- Reject one branch of `Promise.all` while recovery is active and work is queued.
  Cover both an error escaping the transaction callback and one caught while the callback continues.
  Also resolve a nested or external callback with work outstanding.
  Check all waiter outcomes, cleanup order, and the absence of late SQL after control returns to the parent, owner, or pool.
- Inject connection loss during recovery and failures of `SAVEPOINT`, `ROLLBACK TO`, and `RELEASE`.
  Check which statement reached the driver, that cleanup failures prevent queued SQL and commit, and that the original error survives in the suppression chain.
  Verify the [connection failure phase](../contributing/architecture/transactions.md#connection-failures) for an owned transaction and the unwrapped connection error for an external one.
