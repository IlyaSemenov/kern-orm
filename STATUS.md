# WIP: opt-in prepared statements

Status of the work on `prepare()` of kern-db queries, parked on this branch until postgres.js fixes [porsager/postgres#1377](https://github.com/porsager/postgres/issues/1377).
Delete this file before the work lands on `main`.

## Need

kern-jobs runs a small fixed set of hot statements in a loop; its "peek" (constant SQL text, a recursive loose index scan, a few parameters) runs once per poll interval by every idle worker and once or more per claim cycle by every busy worker.
Planning dominates its cost: on PostgreSQL 18 with one postgres.js connection, peek unprepared 1.19 ms, prepared 0.20 ms; a claim cycle of 8 slots 2.82 ms unprepared, 1.72 ms with only the peek prepared.
Other statements of kern-jobs have a bad generic plan (a claim statement whose generic plan scans the table sequentially), so preparing is opt-in per statement.
Once released, kern-jobs adds `.prepare()` after `.comment(toStatementLabel("claim:peek"))` in `peekLevels` of `src/worker/db/claim.ts`.

## Decided with the user

- API: `prepare()` / `prepare(false)` on queries, beside `comment()`; `prepare?: boolean` of `SqlStatement`; `createStatement(text, parameters, { prepare: true })`.
- The flag is a hint: a driver that cannot prepare runs the statement unprepared (decision in `decisions/drivers/prepared-statements-as-a-hint.md`).
- Turning preparing off for a pooler is the client's option (`prepare: false` of postgres.js), not an option of the `Database`.
- node-postgres ignores the flag; its support is `backlog/prepared-statements-of-node-postgres.md` under Later.
- Bun SQL ignores the flag: it prepares only per client, and named preparation breaks text results.
- Nothing lands on `main` until postgres.js can honor the flag safely.

## Done on this branch (commit 1 of 2, kern-db)

- `SqlStatement.prepare`, `StatementOptions`, the option of `createStatement` (`packages/db/src/driver.ts`).
- `SqlQuery.prepare()` and `checkPrepareFlag` (`packages/db/src/sql/query.ts`, `packages/db/src/sql/prepare.ts`); `$query` of a `Db` of kern-orm already has the method, since it is the same class.
- The postgres.js driver passes `prepare: true` to `unsafe` for a marked statement (`packages/db/src/drivers/postgres-js.ts`).
- Tests: `sql/query.test.ts`, `driver.test.ts`, `drivers/postgres-js.test.ts`, two tests of `describeDriverContract`, and `tests/postgres-js.test.ts` (checks `pg_prepared_statements`).
- Docs: `docs/database/sql.md` (Prepared statements), `drivers.md`, `custom-drivers.md`, `testing.md`; `architecture/drivers.md`, `architecture/sql-queries.md`, the map of `architecture/README.md`; the decision; `comparison/sql-queries.md`; the backlog item of node-postgres; the changeset `.changeset/prepared-statements-of-sql-text.md`.
- Checks passed at the time of the commit: `types`, `types:ts6`, `test`, `test:node`, `test:package`, `docs:build`; `bench:types` unchanged (0.00% on all 108 counts).

## Blocker: postgres.js recovery of prepared statements

postgres.js prepares the statement, and on failure prepares it again or retries it by itself; the driver cannot change how.
Checked against PostgreSQL 18.7, Node.js 24.18.1:

1. **Text parameters re-serialized on retry (fixed in 4.2.0).**
   On 4.0.0, 4.1.0, and 4.1.1, a retry after `26000` (such as after `DEALLOCATE ALL`) or after a plan whose result types changed serializes the parameters by the types that PostgreSQL describes instead of the declared `unknown` (705), so a JSON text for `jsonb` became a JSON string, and `boolean`, `bytea`, and date texts would be corrupted too.
   4.2.0 does not reproduce it.
   Repro: `sql.unsafe("select jsonb_typeof($1::jsonb) as type", [sql.typed('{"a":1}', 705)], { prepare: true })` twice, `` sql`deallocate all` ``, again: `object`, `object`, `string` on 4.0.0–4.1.1; `object` throughout on 4.2.0.
2. **A query that raises `26000` while it runs is executed again (open: #1377).**
   `failed()` of `src/connection.js` handles `26000` before checking `x.bound`, so a function that raises `invalid_sql_statement_name` after `nextval` runs twice on every other call; 3.4.10 runs it once.
3. **No retry when another query is pipelined on the connection (by design).**
   `retryable()` refuses to retry on a reserved connection, or a pool of `max: 1`, when another query has already been sent, since a retry would reorder them; the caller gets `26000` (or `0A000`) outside a transaction.
   Repro: on a reserved connection, prepare `select 17`, `deallocate all`, then send it and `select 18` without awaiting between: the first rejects with `26000`, the second resolves.
   This cannot be fixed in the client: the contract of kern-db must allow it.

## Review findings (Codex) and decisions

Not applied yet; apply them when resuming.

- Accepted, blocked on postgres.js: items 1–3 above.
- `prepare(false)` does not clear `prepare: true` that the `StatementSource` of `startSqlQuery` returns: make the override explicit both ways (keep the source's flag when `prepare` was never called; remove the field on `prepare(false)`, keeping the builder's other fields).
- `new SqlQuery(source, executor, plan[, label])` of `kern-db/builder` broke: make `label` and `prepared` optional again.
- The contract test of `DEALLOCATE ALL` runs after `ALTER TABLE`, which already made postgres.js mark the entry stale, so the `26000` path of a usable entry is untested: split the two scenarios; before `DEALLOCATE ALL`, run a separate marked statement on the connection; in `tests/postgres-js.test.ts`, check through `pg_prepared_statements` that a later run is prepared again.
- Docs promise planning once: preparing saves parsing on every run, and planning only once PostgreSQL chooses the generic plan (five runs gave `custom_plans = 5`, `generic_plans = 0` in one probe); fix `driver.ts`, `sql/query.ts`, `docs/database/sql.md`, `comparison/sql-queries.md`; drop from the decision that a fast custom plan is possible only unprepared (`force_custom_plan` gives one to a prepared statement too).
- The connection cache of postgres.js is not LRU: `register()` evicts the first usable entry in the order of the `Map`, and a hit does not reorder it; remove "least recently used" from `postgres-js.ts`, `architecture/drivers.md`, `comparison/sql-queries.md`, `backlog/prepared-statements-of-node-postgres.md`.
- "Same results and errors" is too strong: a literal such as `'now'::timestamptz` is evaluated at preparation; in a transaction a prepared statement can fail with `26000` (its name was removed, such as by `DEALLOCATE`, before the transaction) as well as with `0A000`; add the pipelining limit of item 3. Narrow `architecture/drivers.md`, `docs/database/custom-drivers.md`, the JSDoc of `SqlQuery.prepare`, `docs/database/sql.md`, and the decision.
- kern-orm users already get `db.$query(...).prepare()` and `$queryOn`: document it in `docs/orm/queries/sql-statements.md` beside comments, and add `kern-orm` to the changeset (or a changeset of its own).
- `comparison/sql-queries.md` overgeneralizes Drizzle from one adapter: say that `execute` gives no way to mark one SQL text, without claiming what every adapter sends.
- `checkPrepareFlag` has one consumer: move it into `sql/query.ts` (and out of the map) until the ORM needs it in commit 2.
- Shorten the changeset: name `prepare()` and the `createStatement` option, that the postgres.js driver honors it when its client prepares, and that node-postgres and Bun SQL ignore it.
- Not verified: a real PgBouncer in transaction mode with `prepare: false`; a change of only a type modifier of a result column, such as `varchar(10)` to `varchar(20)`.

## Resuming

1. Check #1377. Once a release fixes it, find the first version without items 1 and 2 (rerun both repros) and require it: the `postgres` entry of the catalog and the peer range of `kern-db` (read `development/supported-versions.md` first).
2. Apply the review findings above, with the contract narrowed for item 3 and for parse-time literals.
3. Rerun the checks of `AGENTS.md`, run `/agent-review` with codex, and commit commit 1 on `main` without this file.
4. Commit 2 (kern-orm): `.prepare()` on table queries, `transform`, `$select`, and mutations, kept by derived queries as `comment` is; replace the positional `comment` of `compileStatement` with `{ comment, prepare }`; export the flag check through `kern-db/builder`; a page of the ORM docs beside `query-comments.md`; update `docs/orm/testing.md` ("The drivers of kern-orm send unnamed statements"); remove the "Prepared statements" section of `backlog/execution-of-queries.md`, move Drizzle `.prepare(name)` and Orchid `$prepare` to `comparison/queries.md`, and update the `prepared-statements` row of `docs/.vitepress/comparison/orm.ts`; a changeset of kern-orm.

## Handoff

```
Continue the opt-in prepared statements of kern-db and kern-orm from the branch wip/prepare, whose STATUS.md holds the need, the decisions, the review findings, and the blocker.

First check whether porsager/postgres#1377 is fixed in a release. If not, stop and report. If it is, rebase wip/prepare onto main, rerun the repros of STATUS.md against the fixed postgres.js to find the minimum version without both defects, raise the required postgres.js version, then apply every accepted review finding listed in STATUS.md, narrowing the driver contract for the pipelining limit and parse-time literals. Propose the commits before writing code: commit 1 is kern-db (statement flag, SqlQuery.prepare, postgres.js driver), commit 2 is kern-orm (.prepare() on ORM queries). Remove STATUS.md in commit 1.
```
