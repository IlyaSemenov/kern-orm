# Stopping a temporary PostgreSQL server

`startTemporaryPostgres` starts a server that must not outlive the test run, also when the run fails, is interrupted, or is killed, under any test runner on Node.js and Bun.

A detached shell process starts the server, stops it, and deletes its files.
Once the server runs, the shell process reads its standard input, a pipe whose writing end only the test process holds.
The operating system closes that end when the test process ends in any way, and then the shell process cleans up.
The application calls nothing, and a process killed while the server starts leaves nothing either, since the same process runs all steps in order.
It costs a process beside the server, and a shell script, which does not work on Windows.

The alternatives:

- A hook of the test runner that calls `stop` is simple and explicit, but it does not run when the process is killed, and `bun:test` has no hook of the whole run for a module that a test file imports.
  `stop` remains for an application that wants to stop the server earlier.
- `process.on("exit")` needs no other process, but it does not run when the process is killed, nor at the end of `bun test` in Bun 1.4.5.
- A watcher that polls the process of the tests by its ID sees every end, but later, and it may take another process with a reused ID for it.
- [`pg_tmp`](https://eradman.com/ephemeralpg/) stops a server that has had no connections for some time.
  It must be installed besides PostgreSQL, and a pause between connections longer than that time stops a server that the tests still need.
