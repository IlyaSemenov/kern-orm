# Callbacks after the commit that never reject the transaction

`afterCommit` of a `Database` and `$afterCommit` of a `Db` run a callback once the current transaction has committed, such as to send a notification or to clear a cache.
Functions that change data add such callbacks without knowing whether a caller runs them in a transaction of its own, so a callback belongs to the level in which it was added, and runs only if every level around it is kept.

```ts
export function publishForm(formId: string) {
  return db.$ensureTransaction(async () => {
    await db.form.find(formId).update({ published: true })
    db.$afterCommit(() => notifySubscribers(formId))
  })
}
```

They run in the memory of the process, so a process that ends after `COMMIT` loses them; a job enqueued in the transaction is the way to keep such work.

## Running the callback at once outside a transaction

`$afterCommit` of Orchid ORM does so, on the next microtask, so the code needs no `$ensureTransaction` around a single statement.
But a call whose transaction is missing by mistake, such as one after the callback of the transaction, would send a notification of changes that may still fail, and the call returns nothing by which its caller could wait for the callback or learn of its error.
Code may rely on the error, so a mode that runs the callback at once would be an option or a method of its own.

## Rejecting the transaction with the error of a callback

The caller would learn of the error where it awaits the transaction.
But a caller takes a rejection of a transaction as one that was not committed, and may run it again, which would apply the changes twice.
An error of a class of its own would tell the cases apart, but only to callers that check for it.
So the error goes to `onAfterCommitError`, as a failed release goes to `onReleaseError`.
Passing it to `onReleaseError` would mix two failures in a handler that is named after one.

## Resolving the transaction without waiting for the callbacks

The transaction would resolve sooner.
But a process that ends once its work resolved, such as a script or a serverless function, could interrupt the callbacks, and one that closes its database then would make their later statements reject.
A test would have to wait for them by other means.
A callback can still start its work without returning its promise, while a transaction that did not wait would give its caller nothing to wait for.

## Running the callbacks at once

Callbacks that wait for other services would finish sooner together than one after another.
But one that depends on another, such as a notification that must follow the clearing of a cache, would need to know of it, and many callbacks that run queries would take many connections of the pool at once.
One callback can run several tasks at once with `Promise.all`.

## Passing the callbacks to the owner when an external transaction settles

`externalTransaction` could pass all callbacks on at its end, or return them.
But its owner may commit after it rejected, such as after it caught the error of the callback, and those callbacks belong to work that was committed.
An owner with savepoints of its own also could not tell in which of them a callback was added.
So the level passes each callback on as soon as it reaches the level.
