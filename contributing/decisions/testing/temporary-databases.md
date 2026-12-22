# Tests that commit in copies of the database

A test of what concurrent transactions do to each other needs transactions that commit, on several connections, and leaves its changes behind.
`wrapTestWithCommits` gives each such test a copy of a prepared database, and passes the operations of the `Database` of the application to the copy while the test runs:

```ts
const { wrapTestWithCommits } = createTestHelpers(database, { before, after })

const testWithCommits = wrapTestWithCommits(runnerTest, {
  connect: name => postgresJsDriver(postgres(process.env.DATABASE_URL!, { database: name })),
  prepare: () => migrate(db, migrations),
})
```

The application gives only what differs between applications: how its client connects to a database by name, and what the database holds.
The test and the code under test use the `db` that they import.
It costs every operation of a database created with `test: true` a read of an `AsyncLocalStorage`; other databases skip the lookup.

The alternatives:

- The same functions as options of `createTestHelpers` register all hooks in one call and share one template between wrappers.
  But beside `before` and `after`, `prepare` reads as a preparation of all tests and `connect` as the connection of the database, and an object around them needs a name that explains it.
- A public function that creates a database, empty or a copy, and returns its name takes no function that connects, and composes with any setup.
  But every application then writes the same code to create the template, connect, close, and drop in the right order, and the code under test reaches the copy only when the application passes the database to it, or binds its `Db` to a function that returns the database of the current context.
- An object of a server that it starts itself, with methods that prepare a template and copy it, does not work on the test server that an application already has, such as a service of its CI.
  Vitest and `node:test` also run test files in other processes than their global setup, where the object is not available.
- Deleting the data after each test needs no other database, but the tests that commit cannot run beside the other tests, and the deletion must know every table.
