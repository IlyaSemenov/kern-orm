import { afterAll, beforeAll, describe, expect, it } from "bun:test"

import { getRejection, getThrownError } from "@kern-orm/test-harness/errors"
import { describePostgres } from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import postgres from "postgres"

import { createDatabase } from "../database"
import type { Driver } from "../driver"
import { createStatement } from "../driver"
import { postgresJsDriver } from "../drivers/postgres-js"
import * as t from "../types"

import type { CommitTestOptions } from "./database-copies"
import { createSubscriptionRecorder } from "./subscription-recorder"
import { createTestHelpers, openTestFixture, openTestTransaction } from "./test-helpers"

/** Function that `declareTest` of a manual runner keeps instead of running it. */
type TestBody = (...args: unknown[]) => Promise<unknown>

/** Declares a test by returning its function, for the test to run it. */
const declareTest = (_name: string, body: TestBody) => body

/** Options of `createRecordedDatabase`. */
interface RecordedDatabaseOptions {
  prepare?: () => Promise<unknown>
  /** Answers a line of the log; it can wait or throw to fail the statement. */
  respond?: (line: string) => void | Promise<void>
  /** Called when the driver of a database, `template` or `copy 1`, closes; it can wait or throw to fail the closing. */
  closeDriver?: (target: string) => void | Promise<void>
  onAfterCommitError?: (error: unknown) => void
}

/** Creates a database for tests over a recording driver, whose log also has the statements of the databases of the tests, each named by its order: `template` or `copy 1`. */
function createRecordedDatabase({
  prepare = async () => {},
  respond = () => {},
  closeDriver = () => {},
  onAfterCommitError,
}: RecordedDatabaseOptions = {}) {
  const log: string[] = []
  const names = new Map<string, string>()
  /** Replaces the random names of the databases by their order. */
  const rename = (text: string) =>
    text.replaceAll(/kern_test_[\da-f]{32}/g, name => {
      if (!names.has(name)) {
        names.set(name, names.size === 0 ? "template" : `copy ${names.size}`)
      }
      return names.get(name)!
    })
  const createDriver = (name: string): Driver => {
    const target = rename(name)
    const { driver } = createRecordingDriver({
      async respond({ text }) {
        // The check of what `connect` connects to, which the log leaves out.
        if (text === "SELECT current_database()::text") {
          return { rows: [[name]] }
        }
        const line = `${target}: ${rename(text)}`
        log.push(line)
        await respond(line)
        return {}
      },
    })
    return {
      ...driver,
      async close() {
        await closeDriver(target)
        await driver.close()
      },
    }
  }
  const database = createDatabase({
    driver: createDriver("server"),
    test: true,
    onAfterCommitError,
  })
  const afterHooks: (() => Promise<void>)[] = []
  const helpers = createTestHelpers(database, {
    before: () => {},
    after: hook => afterHooks.push(hook),
  })
  const options: CommitTestOptions = { connect: createDriver, prepare }
  return {
    database,
    log,
    run: (text: string) => database.execute(createStatement(text)),
    runAfterHooks: () => Promise.all(afterHooks.map(hook => hook())),
    ...helpers,
    options,
    test: helpers.wrapTestWithCommits(declareTest, options),
  }
}

const createTemplate = 'server: CREATE DATABASE "template" TEMPLATE "template0"'
const dropTemplate = 'server: DROP DATABASE IF EXISTS "template" WITH (FORCE)'
const createCopy = 'server: CREATE DATABASE "copy 1" TEMPLATE "template"'
const dropCopy = 'server: DROP DATABASE IF EXISTS "copy 1" WITH (FORCE)'

/** Never settles. */
const hang = () => new Promise<never>(() => {})

describe("tests that commit", () => {
  it("prepares one template, drops each copy after its test and the template after the suite", async () => {
    const { database, log, run, runAfterHooks, test } = createRecordedDatabase({
      prepare: () => run("migrate"),
    })

    await test("1", () => database.transaction(() => run("test 1")))()
    await test("2", () => run("test 2"))()
    await runAfterHooks()

    expect(log).toEqual([
      createTemplate,
      "template: migrate",
      createCopy,
      "copy 1: BEGIN",
      "copy 1: test 1",
      "copy 1: COMMIT",
      dropCopy,
      'server: CREATE DATABASE "copy 2" TEMPLATE "template"',
      "copy 2: test 2",
      'server: DROP DATABASE IF EXISTS "copy 2" WITH (FORCE)',
      dropTemplate,
    ])
  })

  it("runs the callbacks of afterCommit after the commit in the copy, and passes their errors to onAfterCommitError of the database", async () => {
    const errors: unknown[] = []
    const failure = new Error("failure")
    const { database, log, run, test } = createRecordedDatabase({
      onAfterCommitError: error => errors.push(error),
    })

    await test("1", () =>
      database.transaction(async () => {
        database.afterCommit(() => run("after"))
        database.afterCommit(() => Promise.reject(failure))
      }))()

    expect(log.filter(line => line.startsWith("copy 1"))).toEqual([
      "copy 1: BEGIN",
      "copy 1: COMMIT",
      "copy 1: after",
    ])
    expect(errors).toEqual([failure])
  })

  it("creates no template when no test runs", async () => {
    const { log, runAfterHooks } = createRecordedDatabase()
    await runAfterHooks()

    expect(log).toEqual([])
  })

  it("prepares a new template after the previous suite ends", async () => {
    const { log, run, runAfterHooks, test } = createRecordedDatabase({
      prepare: () => run("migrate"),
    })

    await test("1", async () => {})()
    await runAfterHooks()
    await test("2", async () => {})()

    expect(log.filter(line => line.endsWith("migrate"))).toHaveLength(2)
  })

  it("drops the template when the database closes before the after hook", async () => {
    const { database, log, runAfterHooks, test } = createRecordedDatabase()
    await test("commits", async () => {})()

    await database.close()
    expect(log.at(-1)).toBe(dropTemplate)
    await runAfterHooks()

    expect(log.filter(line => line === dropTemplate)).toHaveLength(1)
  })

  it("rejects the test helpers of transactions that roll back, and external transactions", async () => {
    const { database, log, test, testTransaction } = createRecordedDatabase()
    await using opened = await openTestTransaction(database)
    const inTest = "in a test that commits: its statements run in a database of its own"
    const reason = `${inTest}, where a test transaction would not roll back their changes`
    let called = false
    const callback = async () => {
      called = true
    }

    await test("commits", async () => {
      expect(await getRejection(testTransaction(callback))).toEqual(
        new Error(`Cannot start a test transaction ${reason}`),
      )
      expect(await getRejection(openTestFixture(database, callback))).toEqual(
        new Error(`Cannot open a test fixture ${reason}`),
      )
      expect(await getRejection(openTestTransaction(database))).toEqual(
        new Error(`Cannot open a test transaction ${reason}`),
      )
      expect(await getRejection(opened.run(callback))).toEqual(
        new Error(`Cannot run a callback in an open test transaction ${reason}`),
      )
      const connection = { execute: hang, executeScript: hang }
      expect(await getRejection(database.externalTransaction(connection, callback))).toEqual(
        new Error(
          "Cannot run an external transaction on a database created with test: true: the owner of the transaction may commit it",
        ),
      )
    })()

    expect(called).toBe(false)
    expect(log.filter(line => line.startsWith("copy 1"))).toEqual([])
  })

  describe("failures", () => {
    it("rejects every test with the failure of prepare, and drops the template", async () => {
      let attempts = 0
      const { log, test } = createRecordedDatabase({
        async prepare() {
          attempts++
          throw new Error("The migration failed")
        },
      })

      for (const name of ["1", "2"]) {
        expect(await getRejection(test(name, async () => {})())).toEqual(
          new Error("The migration failed"),
        )
      }

      expect(attempts).toBe(1)
      expect(log).toEqual([createTemplate, dropTemplate])
    })

    it("keeps the failure of prepare when dropping the template fails too", async () => {
      const { test } = createRecordedDatabase({
        prepare: () => Promise.reject(new Error("The migration failed")),
        respond(line) {
          if (line === dropTemplate) {
            throw new Error("The drop failed")
          }
        },
      })

      const error = (await getRejection(test("1", async () => {})())) as SuppressedError
      expect(error).toBeInstanceOf(SuppressedError)
      expect(error.error).toEqual(new Error("The drop failed"))
      expect(error.suppressed).toEqual(new Error("The migration failed"))
    })

    it("drops the template when closing its driver fails", async () => {
      const { log, test } = createRecordedDatabase({
        closeDriver() {
          throw new Error("The closing failed")
        },
      })

      expect(await getRejection(test("1", async () => {})())).toEqual(
        new Error("The closing failed"),
      )
      expect(log).toEqual([createTemplate, dropTemplate])
    })

    it("rejects a test before its body runs when connect opens another database for its copy", async () => {
      const { log, options, run, wrapTestWithCommits } = createRecordedDatabase()
      let connected = 0
      const test = wrapTestWithCommits(declareTest, {
        ...options,
        // Such as after a change of the environment that the client reads.
        connect: name => options.connect(++connected === 3 ? "shared" : name),
      })

      await test("1", () => run("test 1"))()
      const error = (await getRejection(test("2", () => run("test 2"))())) as Error

      expect(error.message).toMatch(
        /^wrapTestWithCommits expected database kern_test_[\da-f]{32}, but connect opened shared\. /,
      )
      expect(log.filter(line => line.endsWith("test 1") || line.endsWith("test 2"))).toEqual([
        "copy 1: test 1",
      ])
      expect(log.at(-1)).toBe('server: DROP DATABASE IF EXISTS "copy 2" WITH (FORCE)')
    })

    it("drops the copy of a test that fails", async () => {
      const { log, test } = createRecordedDatabase()
      const failing = test("fails", () => Promise.reject(new Error("The test failed")))

      expect(await getRejection(failing())).toEqual(new Error("The test failed"))
      expect(log.at(-1)).toBe(dropCopy)
    })

    it("keeps the failure of a test when dropping its copy fails too", async () => {
      const { test } = createRecordedDatabase({
        respond(line) {
          if (line === dropCopy) {
            throw new Error("The drop failed")
          }
        },
      })
      const failing = test("fails", () => Promise.reject(new Error("The test failed")))

      const error = (await getRejection(failing())) as SuppressedError
      expect(error).toBeInstanceOf(SuppressedError)
      expect(error.error).toEqual(new Error("The drop failed"))
      expect(error.suppressed).toEqual(new Error("The test failed"))
    })
  })

  describe("aborts", () => {
    it("rejects a test aborted during prepare, which goes on for the other tests", async () => {
      const migrated = Promise.withResolvers<void>()
      const { log, run, test } = createRecordedDatabase({ prepare: () => migrated.promise })
      const controller = new AbortController()

      const aborted = test("aborted", () => run("aborted"))({ signal: controller.signal })
      const passed = test("passes", () => run("passed"))()
      controller.abort(new Error("The test timed out"))
      expect(await getRejection(aborted as Promise<void>)).toEqual(new Error("The test timed out"))
      migrated.resolve()
      await passed

      expect(log).toEqual([createTemplate, createCopy, "copy 1: passed", dropCopy])
    })

    it("rejects a test aborted while its copy closes, and drops the copy", async () => {
      const closing = Promise.withResolvers<void>()
      const { log, test } = createRecordedDatabase({
        closeDriver(target) {
          if (target === "copy 1") {
            closing.resolve()
            return hang()
          }
        },
      })
      const controller = new AbortController()

      const running = test("times out", async () => {})({ signal: controller.signal })
      await closing.promise
      controller.abort(new Error("The test timed out"))

      expect(await getRejection(running as Promise<void>)).toEqual(new Error("The test timed out"))
      expect(log.at(-1)).toBe(dropCopy)
    })

    const ended = new Error(
      "The test did not end before the hooks after the tests or the closing of the database",
    )

    it("drops the template in the after hook while prepare hangs", async () => {
      const preparing = Promise.withResolvers<void>()
      const { log, runAfterHooks, test } = createRecordedDatabase({
        prepare() {
          preparing.resolve()
          return hang()
        },
      })
      const rejection = getRejection(test("waits", async () => {})())
      await preparing.promise
      await runAfterHooks()

      expect(await rejection).toEqual(ended)
      expect(log).toEqual([createTemplate, dropTemplate])
    })

    it("does not call prepare when the database closes while its connection is checked", async () => {
      const { database, options, wrapTestWithCommits } = createRecordedDatabase()
      const checking = Promise.withResolvers<void>()
      const checked = Promise.withResolvers<void>()
      let prepared = false
      const test = wrapTestWithCommits(declareTest, {
        connect(name) {
          const driver = options.connect(name)
          return {
            ...driver,
            async execute(statement) {
              checking.resolve()
              await checked.promise
              return driver.execute(statement)
            },
          }
        },
        prepare: async () => {
          prepared = true
        },
      })

      const rejection = getRejection(test("1", async () => {})())
      await checking.promise
      await database.close()
      checked.resolve()
      expect(await rejection).toBeInstanceOf(Error)
      // Lets the check that was running continue.
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(prepared).toBe(false)
    })

    it("ends a running test and drops its copy when the database closes", async () => {
      const started = Promise.withResolvers<void>()
      const { database, log, test } = createRecordedDatabase()
      const running = test("runs", () => {
        started.resolve()
        return hang()
      })
      const rejection = getRejection(running())
      await started.promise
      await database.close()

      expect(await rejection).toEqual(ended)
      expect(log).toEqual([createTemplate, createCopy, dropCopy, dropTemplate])
    })

    it("retries a failed drop in the after hook when a test aborts", async () => {
      let attempts = 0
      const { log, runAfterHooks, test } = createRecordedDatabase({
        respond(line) {
          if (line === dropCopy && ++attempts === 1) {
            throw new Error("The drop failed")
          }
        },
      })
      const controller = new AbortController()
      const running = test("times out", () => {
        controller.abort(new Error("The test timed out"))
        return hang()
      })
      await getRejection(running({ signal: controller.signal }))
      await runAfterHooks()

      expect(attempts).toBe(2)
      expect(log.filter(line => line === dropTemplate)).toHaveLength(1)
    })

    it("rejects the after hook when a copy or its template cannot be dropped", async () => {
      for (const failing of [dropCopy, dropTemplate]) {
        const { runAfterHooks, test } = createRecordedDatabase({
          respond(line) {
            if (line === failing) {
              throw new Error("The drop failed")
            }
          },
        })
        const started = Promise.withResolvers<void>()
        const rejection = getRejection(
          test("hangs", () => {
            started.resolve()
            return hang()
          })(),
        )
        await started.promise

        expect(await getRejection(runAfterHooks())).toEqual(new Error("The drop failed"))
        await rejection
      }
    })

    it("rejects the after hook with every failure when neither a copy nor its template can be dropped", async () => {
      const { runAfterHooks, test } = createRecordedDatabase({
        respond(line) {
          if (line === dropCopy || line === dropTemplate) {
            throw new Error(line)
          }
        },
      })
      await getRejection(test("commits", async () => {})())

      const error = (await getRejection(runAfterHooks())) as SuppressedError
      expect(error).toBeInstanceOf(SuppressedError)
      expect([error.error, error.suppressed]).toEqual([
        new Error(dropCopy),
        new Error(dropTemplate),
      ])
    })

    it("rejects the after hook when dropping the template of a hanging prepare fails", async () => {
      const preparing = Promise.withResolvers<void>()
      const { runAfterHooks, test } = createRecordedDatabase({
        prepare() {
          preparing.resolve()
          return hang()
        },
        respond(line) {
          if (line === dropTemplate) {
            throw new Error("The drop failed")
          }
        },
      })
      const rejection = getRejection(test("waits", async () => {})())
      await preparing.promise

      expect(await getRejection(runAfterHooks())).toEqual(new Error("The drop failed"))
      await rejection
    })

    it("drops a copy whose creation ends after the database starts to close", async () => {
      const creating = Promise.withResolvers<void>()
      const created = Promise.withResolvers<void>()
      const { database, log, run, test } = createRecordedDatabase({
        respond(line) {
          if (line === createCopy) {
            creating.resolve()
            return created.promise
          }
        },
      })
      const rejection = getRejection(test("runs", () => run("test"))())
      await creating.promise
      const closing = database.close()
      created.resolve()
      await closing

      expect(await rejection).toEqual(ended)
      expect(log).toEqual([createTemplate, createCopy, dropCopy, dropTemplate])
    })
  })

  describe("getCommitTestDriver", () => {
    it("returns the driver of the current test beside a test of another wrapper", async () => {
      const {
        log,
        run,
        getCommitTestDriver,
        options,
        test: test1,
        wrapTestWithCommits,
      } = createRecordedDatabase()
      const test2 = wrapTestWithCommits(declareTest, options)
      const started = Promise.withResolvers<void>()
      const checked = Promise.withResolvers<void>()

      const running1 = test1("1", async () => {
        await started.promise
        await getCommitTestDriver().execute(createStatement("driver of test 1"))
        await run("database of test 1")
        checked.resolve()
      })()
      const running2 = test2("2", async () => {
        started.resolve()
        await checked.promise
        await getCommitTestDriver().execute(createStatement("driver of test 2"))
        await run("database of test 2")
      })()
      await Promise.all([running1, running2])

      const [target1, target2] = ["test 1", "test 2"].map(name => {
        const targets = log.filter(line => line.endsWith(name)).map(line => line.split(":", 1)[0])
        expect(targets).toHaveLength(2)
        expect(targets[0]).toBe(targets[1])
        return targets[0]
      })
      expect(target1).not.toBe(target2)
    })

    it("throws outside a test that commits, also in prepare", async () => {
      const error = new Error("getCommitTestDriver works only in a test of wrapTestWithCommits")
      let preparing: unknown
      const { getCommitTestDriver, test, testTransaction } = createRecordedDatabase({
        async prepare() {
          preparing = getThrownError(getCommitTestDriver)
        },
      })
      await test("commits", async () => {})()

      expect(getThrownError(getCommitTestDriver)).toEqual(error)
      await testTransaction(async () => expect(getThrownError(getCommitTestDriver)).toEqual(error))
      expect(preparing).toEqual(error)
    })

    it("throws in code of a test that runs after the test ends", async () => {
      const { getCommitTestDriver, test } = createRecordedDatabase()
      const ended = Promise.withResolvers<void>()
      let late: Promise<unknown> | undefined
      await test("commits", async () => {
        late = ended.promise.then(() => getThrownError(getCommitTestDriver))
      })()
      ended.resolve()

      expect(await late).toEqual(
        new Error("getCommitTestDriver works only in a test of wrapTestWithCommits"),
      )
    })
  })
})

describePostgres(
  "tests that commit in PostgreSQL",
  ({ database, getCommitTestDriver, testTransaction, wrapTestWithCommits }) => {
    const options: CommitTestOptions = {
      connect: name =>
        postgresJsDriver(postgres(process.env.DATABASE_URL!, { database: name, onnotice() {} })),
      prepare: () =>
        database.script(
          "CREATE TABLE kern_copy (id integer PRIMARY KEY); INSERT INTO kern_copy VALUES (1)",
        ),
    }
    const testWithCommits = wrapTestWithCommits(it, options)
    // Without `onTestFinished`, the tests take the signal that is passed to them.
    const manual = createTestHelpers(database, { before: beforeAll, after: afterAll })
    /** Returns the test function instead of declaring it, to check how it rejects. */
    const wrapBody = manual.wrapTestWithCommits(declareTest, options)

    const countRecords = () =>
      database.query`SELECT count(*)::integer FROM kern_copy`.get(t.integer)

    const databaseExists = (name: string) =>
      testTransaction(() =>
        database.query`SELECT EXISTS (SELECT FROM pg_database WHERE datname = ${name})`.get(
          t.boolean,
        ),
      )

    testWithCommits("commits transactions", async () => {
      await database.transaction(() => database.query`INSERT INTO kern_copy VALUES (2)`)
      expect(await countRecords()).toBe(2)
    })

    testWithCommits("does not see the commits of another test", async () => {
      expect(await countRecords()).toBe(1)
    })

    testWithCommits("runs transactions beside each other", async () => {
      const locked = Promise.withResolvers<void>()
      const skipped = Promise.withResolvers<void>()
      await Promise.all([
        database.transaction(async () => {
          await database.query`SELECT id FROM kern_copy FOR UPDATE`
          locked.resolve()
          await skipped.promise
        }),
        database.transaction(async () => {
          await locked.promise
          const free = await database.query`
          SELECT count(*)::integer FROM (SELECT id FROM kern_copy FOR UPDATE SKIP LOCKED) AS free
        `.get(t.integer)
          skipped.resolve()
          expect(free).toBe(0)
        }),
      ])
    })

    testWithCommits("runs sessions", async () => {
      const isLocked = await database.session(() => database.tryLock("kern_copy"))
      expect(isLocked).toBe(true)
    })

    testWithCommits("delivers notifications to the driver of the test", async () => {
      const recorder = createSubscriptionRecorder()
      using _subscription = getCommitTestDriver().listen("kern_copy", recorder.handlers)
      await recorder.listening()
      await database.query`SELECT pg_notify('kern_copy', 'ready')`
      await recorder.payload("ready")
    })

    it("rejects before prepare when connect opens the wrong database", async () => {
      let prepared = false
      const body = manual.wrapTestWithCommits(declareTest, {
        connect: () => postgresJsDriver(postgres(process.env.DATABASE_URL!)),
        prepare: async () => {
          prepared = true
        },
      })("commits", async () => {})
      const shared = await testTransaction(() =>
        database.query`SELECT current_database()::text`.get(t.text),
      )

      expect(((await getRejection(body())) as Error).message).toContain(
        `, but connect opened ${shared}. `,
      )
      expect(prepared).toBe(false)
    })

    it("drops the copy under a transaction that a failed test leaves open", async () => {
      const opened = Promise.withResolvers<string>()
      const body = wrapBody("fails", async () => {
        void database
          .transaction(async () => {
            opened.resolve(await database.query`SELECT current_database()::text`.get(t.text))
            await new Promise(() => {})
          })
          .catch(() => {})
        await opened.promise
        throw new Error("The test failed")
      })

      expect(await getRejection(body())).toEqual(new Error("The test failed"))
      expect(await databaseExists(await opened.promise)).toBe(false)
    })

    it("drops the copy under transactions that wait forever once the signal of the test aborts", async () => {
      const controller = new AbortController()
      const waiting = Promise.withResolvers<string>()
      const statement = Promise.withResolvers<unknown>()
      const body = wrapBody("times out", async () => {
        await database.transaction(async () => {
          waiting.resolve(await database.query`SELECT current_database()::text`.get(t.text))
          await database.query`SELECT pg_sleep(60)`.then(statement.resolve, statement.resolve)
          await new Promise(() => {})
        })
      })
      const run = body({ signal: controller.signal })
      const name = await waiting.promise
      expect(await databaseExists(name)).toBe(true)
      controller.abort(new Error("The test timed out"))

      // The transaction never ends by itself, so the cleanup must not wait for it.
      expect(await getRejection(run)).toEqual(new Error("The test timed out"))
      expect(await statement.promise).toBeInstanceOf(Error)
      expect(await databaseExists(name)).toBe(false)
    })
  },
)
