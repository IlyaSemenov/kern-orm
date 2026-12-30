# Requests to an in-process server in the async context of their sender

An integration suite may start one HTTP server in the process of its tests and call it with `fetch`.
The handler of a request does not inherit the async context of the test that sent it, so its queries run outside the test transaction, and the database rejects them.

The testing guides give a recipe without an API of the test helpers: the client of the tests takes `AsyncLocalStorage.snapshot()` for each request and passes its ID in a header, and the server runs the handler in that snapshot.
The request is bound to the test that sent it, so test transactions without a fixture may run at once, and the queries of a late request reject as other late code of its test does.

The recipe has costs:

- A request needs the header, so a plain `fetch` in a test is refused.
- The handler of a late request may start and do other work before its first query rejects.
- The handler gets the whole context of its caller, so a request sent inside a transaction of the test runs in that transaction.

The alternatives:

- A helper that runs a callback in the current test of the process, such as `runInCurrentTest(() => handleRequest(request))`, needs a change of the server alone.
  But it finds the test when the server handles the request rather than when the test sends it, so a request that a test does not await may change the data of the next test, also when every test passes.
  In a trial with `bun:test` and PostgreSQL, where each of 200 tests in a fixture sent one such request and the server waited 1 to 3 ms before it looked up the current test, 30 to 45% of the requests were handled during the next test.
  It also cannot choose between tests that run at once.
- Helpers that return the ID of the current test and run a callback in the test of an ID need the same header.
  They can refuse a late request before its handler starts.
  They add public API for what a few lines of the application do.
- Patching `emit` of `http.Server` to run every request in a snapshot of the running test changes a global of Node.js, and finds the current test of the process too.

Reconsider helpers of the package when suites need to refuse late requests before their handlers start.
