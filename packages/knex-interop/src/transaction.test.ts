import { describe, expect, test } from "bun:test"
import { AsyncLocalStorage } from "node:async_hooks"
import { setImmediate } from "node:timers/promises"

import { getRejection } from "@kern-orm/test-harness/errors"
import { describePooledPostgres } from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase, QueryError } from "kern-db"
import type { Knex } from "knex"
import pg from "pg"

import { describeVersions } from "./testing"

/** Database over the recording driver with a function that lists the texts of its statements. */
function createRecorder() {
  const { driver, statements } = createRecordingDriver()
  return {
    database: createDatabase({ driver }),
    getTexts: () => statements.map(({ text }) => text),
    statements,
  }
}

describeVersions("transactions", ({ createKnex, objection }) => {
  describe("without a server", () => {
    test("Kern sends BEGIN, COMMIT, and the savepoints of a nested transaction", async () => {
      const { database, getTexts, statements } = createRecorder()
      const knex = createKnex(database)
      await knex.transaction(async trx => {
        await trx.raw("SELECT 1")
        await trx.transaction(nested => nested.raw("SELECT 2"))
      })
      expect(getTexts()).toEqual([
        "BEGIN",
        "SELECT 1",
        "SAVEPOINT kern_1",
        "SELECT 2",
        "RELEASE SAVEPOINT kern_1",
        "COMMIT",
      ])
      expect(new Set(statements.map(({ connection }) => connection))).toEqual(new Set([1]))
    })

    test.each(["read committed", "repeatable read", "serializable"] as const)(
      "begins at the isolation level %s",
      async isolationLevel => {
        const { database, getTexts } = createRecorder()
        await createKnex(database).transaction(trx => trx.raw("SELECT 1"), { isolationLevel })
        expect(getTexts()[0]).toBe(`BEGIN ISOLATION LEVEL ${isolationLevel.toUpperCase()}`)
      },
    )

    test("begins a read-only transaction, also at an isolation level, and makes a nested one read-only", async () => {
      const { database, getTexts } = createRecorder()
      const knex = createKnex(database)
      await knex.transaction(trx => trx.raw("SELECT 1"), {
        isolationLevel: "repeatable read",
        readOnly: true,
      })
      await knex.transaction(trx =>
        trx.transaction(nested => nested.raw("SELECT 2"), { readOnly: true }),
      )
      expect(getTexts()).toEqual([
        "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
        "SELECT 1",
        "COMMIT",
        "BEGIN",
        "SAVEPOINT kern_1",
        "SELECT set_config('transaction_read_only', 'on', true)",
        "SELECT 2",
        "RELEASE SAVEPOINT kern_1",
        "COMMIT",
      ])
    })

    test("ignores readOnly: false, as Knex", async () => {
      const { database, getTexts } = createRecorder()
      await createKnex(database).transaction(
        trx => trx.transaction(nested => nested.raw("SELECT 1"), { readOnly: false }),
        { readOnly: false },
      )
      expect(getTexts()).toEqual([
        "BEGIN",
        "SAVEPOINT kern_1",
        "SELECT 1",
        "RELEASE SAVEPOINT kern_1",
        "COMMIT",
      ])
    })

    test.each([
      [{ isolationLevel: "snapshot" }, "the isolation level snapshot"],
      [{ isolationLevel: "read uncommitted" }, "the isolation level read uncommitted"],
      [{ connection: {} }, "the connection option of a transaction"],
    ])("rejects the options %j before any SQL", async (options, feature) => {
      const { database, getTexts } = createRecorder()
      let called = false
      await expect(
        Promise.resolve(
          createKnex(database).transaction(async () => {
            called = true
          }, options as Knex.TransactionConfig),
        ),
      ).rejects.toEqual(new TypeError(`The Kern Knex client does not support ${feature}`))
      expect(called).toBe(false)
      expect(getTexts()).toEqual([])
    })

    test("rejects a transaction without a callback before any SQL", async () => {
      const { database, getTexts } = createRecorder()
      const knex = createKnex(database)
      const message = "does not support a transaction without a callback"
      await expect(knex.transaction()).rejects.toThrow(message)
      await expect(knex.transaction({ isolationLevel: "serializable" })).rejects.toThrow(message)
      await expect(knex.transactionProvider()()).rejects.toThrow(message)
      const copy = knex.withUserParams({}).withUserParams({})
      await expect(copy.transaction()).rejects.toThrow(message)
      await expect(copy.transactionProvider()()).rejects.toThrow(message)
      expect(getTexts()).toEqual([])
      await knex.transaction(async trx => {
        await expect(trx.transaction()).rejects.toThrow(message)
        await expect(
          Promise.resolve(trx.transaction({ isolationLevel: "serializable" } as never)),
        ).rejects.toThrow(message)
      })
      expect(getTexts()).toEqual(["BEGIN", "COMMIT"])
    })

    test("rejects transaction.start and Model.startTransaction of Objection without giving trx", async () => {
      const { database, getTexts } = createRecorder()
      const knex = createKnex(database)
      const message = "whose callback returns no promise"
      class Item extends objection.Model {}
      await expect(objection.transaction.start(knex)).rejects.toThrow(message)
      await expect(Item.startTransaction(knex)).rejects.toThrow(message)
      expect(getTexts()).toEqual(["BEGIN", "ROLLBACK", "BEGIN", "ROLLBACK"])
    })

    test("rejects transaction.start in a transaction after its rollback, so that the transaction continues", async () => {
      const { database, getTexts } = createRecorder()
      const knex = createKnex(database)
      await knex.transaction(async () => {
        await getRejection(objection.transaction.start(knex))
        await knex.raw("SELECT 1")
      })
      expect(getTexts()).toEqual([
        "BEGIN",
        "SAVEPOINT kern_1",
        "ROLLBACK TO SAVEPOINT kern_1",
        "RELEASE SAVEPOINT kern_1",
        "SELECT 1",
        "COMMIT",
      ])
    })

    test("rejects transaction.start with the error of a failed rollback, which keeps the reason", async () => {
      const failure = new QueryError("rollback failed", { code: "XX000" })
      const { driver } = createRecordingDriver({
        respond({ text }) {
          if (text === "ROLLBACK") throw failure
          return {}
        },
      })
      const knex = createKnex(createDatabase({ driver }))
      expect(await getRejection(objection.transaction.start(knex))).toMatchObject({
        error: failure,
        suppressed: { message: expect.stringContaining("whose callback returns no promise") },
      })
    })

    test("rolls back a transaction whose callback returns no promise, and rejects the queries and commit of its trx", async () => {
      const { database, getTexts } = createRecorder()
      const message = "whose callback returns no promise"
      let trx: Knex.Transaction
      const started = Promise.withResolvers<void>()
      const result = getRejection(
        createKnex(database).transaction(kept => {
          trx = kept
          started.resolve()
        }),
      )
      await started.promise
      await expect(trx!.commit()).rejects.toThrow(message)
      await expect(Promise.resolve(trx!.raw("SELECT 1"))).rejects.toThrow(message)
      expect(await result).toMatchObject({ message: expect.stringContaining(message) })
      expect(getTexts()).toEqual(["BEGIN", "ROLLBACK"])
    })

    test("a callback that returns a promise can resolve another one with trx", async () => {
      const { database, getTexts } = createRecorder()
      const started = Promise.withResolvers<Knex.Transaction>()
      const release = Promise.withResolvers<void>()
      const result = Promise.resolve(
        createKnex(database).transaction(async trx => {
          started.resolve(trx)
          await release.promise
        }),
      )
      const trx = await started.promise
      await trx.raw("SELECT 1")
      release.resolve()
      await result
      expect(getTexts()).toEqual(["BEGIN", "SELECT 1", "COMMIT"])
    })

    test("runs the callbacks of afterCommit of the database after the outermost COMMIT, without those of a nested transaction that rolls back", async () => {
      const { database, getTexts } = createRecorder()
      const calls: [name: string, texts: string[]][] = []
      const add = (name: string) =>
        database.afterCommit(() => {
          calls.push([name, getTexts()])
        })

      await createKnex(database).transaction(async trx => {
        add("transaction")
        await trx.transaction(async nested => {
          add("nested")
          await nested.raw("SELECT 1")
        })
        const failure = new Error("failure")
        const failed = trx.transaction(async () => {
          add("rolled back")
          throw failure
        })
        expect(await getRejection(Promise.resolve(failed))).toBe(failure)
      })

      expect(calls.map(([name]) => name)).toEqual(["transaction", "nested"])
      expect(calls[0]![1].at(-1)).toBe("COMMIT")
    })

    test("commit and executionPromise settle after COMMIT", async () => {
      const sent = Promise.withResolvers<void>()
      const completed = Promise.withResolvers<void>()
      const { driver } = createRecordingDriver({
        async respond({ text }) {
          if (text === "COMMIT") {
            sent.resolve()
            await completed.promise
          }
          return {}
        },
      })
      const settled: string[] = []
      const running: Promise<unknown>[] = []
      const result = Promise.resolve(
        createKnex(createDatabase({ driver })).transaction(async trx => {
          running.push(trx.executionPromise!.then(() => settled.push("executionPromise")))
          running.push(trx.commit("value").then(() => settled.push("commit")))
        }),
      )
      await sent.promise
      await setImmediate()
      expect(settled).toEqual([])
      completed.resolve()
      await result
      await Promise.all(running)
      expect(settled.toSorted()).toEqual(["commit", "executionPromise"])
    })

    test.each(["commit", "rollback"] as const)(
      "rejects queries and transactions started right after %s, before it resolves",
      async end => {
        const { database, getTexts } = createRecorder()
        const knex = createKnex(database)
        const results = Promise.withResolvers<PromiseSettledResult<unknown>[]>()
        await knex.transaction(async trx => {
          void trx[end]()
          results.resolve(
            Promise.allSettled([
              knex.raw("SELECT 1"),
              trx.raw("SELECT 2"),
              knex.transaction(async () => {}),
              trx.transaction(async () => {}),
            ]),
          )
        })
        const statuses = (await results.promise).map(({ status }) => status)
        expect(statuses).toEqual(["rejected", "rejected", "rejected", "rejected"])
        expect(getTexts()).toEqual(["BEGIN", end === "commit" ? "COMMIT" : "ROLLBACK"])
      },
    )

    test("commits, as Knex, when the promise that commit receives rejects", async () => {
      const { database, getTexts } = createRecorder()
      const failure = new Error("value")
      let execution: Promise<unknown>
      const result = createKnex(database).transaction(async trx => {
        execution = getRejection(trx.executionPromise!)
        await trx.commit(Promise.reject(failure))
      })
      expect(await getRejection(result)).toBe(failure)
      expect(await execution!).toBe(failure)
      expect(getTexts()).toEqual(["BEGIN", "COMMIT"])
    })

    test("commit does not wait for the promise that it receives", async () => {
      const value = Promise.withResolvers<string>()
      let execution: Promise<unknown>
      const result = await createKnex(createRecorder().database).transaction(async trx => {
        execution = trx.executionPromise!
        await trx.commit(value.promise)
        value.resolve("value")
      })
      expect(result as unknown).toBe("value")
      expect(await execution!).toBe("value")
    })

    test("rejects with an error of pg for COMMIT, and with an error of the callback as it is", async () => {
      const failure = new QueryError("duplicate key", {
        code: "23505",
        constraint: "item_key",
        cause: { table_name: "item" },
      })
      const { driver } = createRecordingDriver({
        respond({ text }) {
          if (text === "COMMIT") throw failure
          return {}
        },
      })
      const knex = createKnex(createDatabase({ driver }))

      const error = await getRejection(knex.transaction(async () => {}))
      expect(error).toBeInstanceOf(pg.DatabaseError)
      expect(error).toMatchObject({ code: "23505", constraint: "item_key", table: "item" })
      expect((error as Error).cause).toBe(failure)

      expect(await getRejection(knex.transaction(() => Promise.reject(failure)))).toBe(failure)
    })

    test("a statement of trx never runs on the pool", async () => {
      const { driver, statements } = createRecordingDriver()
      const request = new AsyncLocalStorage<string>()
      const requests: [string, string | undefined][] = []
      const database = createDatabase({
        driver,
        onStatement: ({ text }) => void requests.push([text, request.getStore()]),
      })
      const knex = createKnex(database)
      const runOutside = AsyncLocalStorage.snapshot()
      let finished: Knex.Transaction
      await request.run("transaction", async () => {
        await knex.transaction(async trx => {
          finished = trx
          // Knex sends a query when its `then` is called, so it must be called outside.
          await runOutside(() => request.run("other", () => Promise.resolve(trx.raw("SELECT 1"))))
          await runOutside(() => knex.transaction(() => trx.raw("SELECT 2")))
        })
      })
      await expect(Promise.resolve(finished!.raw("SELECT 3"))).rejects.toThrow()
      expect(statements.map(({ connection, text }) => [connection, text])).toEqual([
        [1, "BEGIN"],
        [1, "SELECT 1"],
        [2, "BEGIN"],
        [1, "SELECT 2"],
        [2, "COMMIT"],
        [1, "COMMIT"],
      ])
      // Its transaction runs the statement in the context where it started.
      expect(requests).toContainEqual(["SELECT 1", "transaction"])
    })

    test("rejects trx.transaction in code that its callback did not start", async () => {
      const { database, getTexts } = createRecorder()
      const runOutside = AsyncLocalStorage.snapshot()
      let called = false
      await createKnex(database).transaction(async trx => {
        const nested = runOutside(() =>
          trx.transaction(async () => {
            called = true
          }),
        )
        await expect(Promise.resolve(nested)).rejects.toThrow("its transaction did not start")
      })
      expect(called).toBe(false)
      expect(getTexts()).toEqual(["BEGIN", "COMMIT"])
    })

    test("a statement of trx runs in the savepoint of a nested transaction that sends it, and rejects beside one", async () => {
      const { database, getTexts } = createRecorder()
      await createKnex(database).transaction(async trx => {
        await trx.transaction(() => trx.raw("SELECT 1"))
        await database.transaction(() => Promise.resolve(trx.raw("SELECT 2")))
        const { promise: opened, resolve: open } = Promise.withResolvers<void>()
        const { promise: closed, resolve: close } = Promise.withResolvers<void>()
        const nested = trx.transaction(async () => {
          open()
          await closed
        })
        await opened
        await expect(Promise.resolve(trx.raw("SELECT 3"))).rejects.toThrow("nested transaction")
        close()
        await nested
      })
      expect(getTexts()).toEqual([
        "BEGIN",
        "SAVEPOINT kern_1",
        "SELECT 1",
        "RELEASE SAVEPOINT kern_1",
        "SAVEPOINT kern_1",
        "SELECT 2",
        "RELEASE SAVEPOINT kern_1",
        "SAVEPOINT kern_1",
        "RELEASE SAVEPOINT kern_1",
        "COMMIT",
      ])
    })

    test("late code of a finished nested transaction runs the outer trx in the outer transaction", async () => {
      const { database, getTexts } = createRecorder()
      await createKnex(database).transaction(async trx => {
        const { promise: released, resolve: release } = Promise.withResolvers<void>()
        let late: Promise<unknown> | undefined
        await trx.transaction(async () => {
          late = released.then(() => trx.raw("SELECT 1"))
        })
        release()
        await late
      })
      expect(getTexts()).toEqual([
        "BEGIN",
        "SAVEPOINT kern_1",
        "RELEASE SAVEPOINT kern_1",
        "SELECT 1",
        "COMMIT",
      ])
    })

    test("rejects a nested transaction of the outer trx in late code of a finished nested one", async () => {
      const { database, getTexts } = createRecorder()
      await createKnex(database).transaction(async trx => {
        const released = Promise.withResolvers<void>()
        let late: Promise<unknown> | undefined
        await trx.transaction(async () => {
          late = released.promise.then(() => getRejection(trx.transaction(async () => {})))
        })
        released.resolve()
        expect(await late).toMatchObject({ message: expect.stringContaining("has been ended") })
      })
      expect(getTexts()).toEqual([
        "BEGIN",
        "SAVEPOINT kern_1",
        "RELEASE SAVEPOINT kern_1",
        "COMMIT",
      ])
    })

    test("nested transactions of one trx started at once run one after another", async () => {
      const { database, getTexts } = createRecorder()
      const results = await createKnex(database).transaction(trx =>
        Promise.all(
          [1, 2, 3].map(number =>
            trx.transaction(async nested => {
              await nested.raw(`SELECT ${number}`)
              return number
            }),
          ),
        ),
      )
      expect(results).toEqual([1, 2, 3])
      expect(getTexts()).toEqual([
        "BEGIN",
        ...[1, 2, 3].flatMap(number => [
          "SAVEPOINT kern_1",
          `SELECT ${number}`,
          "RELEASE SAVEPOINT kern_1",
        ]),
        "COMMIT",
      ])
    })
  })

  describePooledPostgres("in PostgreSQL", ({ database }) => {
    const knex = createKnex(database)
    class Item extends objection.Model {
      static override tableName = "kern_knex_item"
      declare id: number
      declare name: string
    }
    Item.knex(knex)
    /** Error that the callbacks of transactions throw to roll them back. */
    const failure = new Error("rollback")

    /** Runs `callback` in a session with an empty table of `Item`. */
    async function withTable(callback: () => Promise<void>) {
      await database.session(async () => {
        await database.script(
          "CREATE TEMP TABLE kern_knex_item (id serial PRIMARY KEY, name text NOT NULL UNIQUE DEFERRABLE INITIALLY DEFERRED)",
        )
        try {
          await callback()
        } finally {
          await database.script("DROP TABLE kern_knex_item")
        }
      })
    }
    const insertWithKern = (name: string) =>
      database.query`INSERT INTO kern_knex_item (name) VALUES (${name})`
    const readNames = async () =>
      (
        await database.execute({
          text: "SELECT name FROM kern_knex_item ORDER BY name",
          parameters: [],
        })
      ).rows.map(([name]) => name)
    /** Inserts a row with each library without passing `trx`. */
    async function insertWithAll() {
      await insertWithKern("kern")
      await Item.query().insert({ name: "objection" })
      await knex("kern_knex_item").insert({ name: "knex" })
      await knex.raw("INSERT INTO kern_knex_item (name) VALUES (?)", ["raw"])
    }
    const names = ["kern", "knex", "objection", "raw"]

    describe.each([
      [
        "database.transaction",
        (callback: () => Promise<unknown>) => database.transaction(callback),
      ],
      ["knex.transaction", (callback: () => Promise<unknown>) => knex.transaction(callback)],
      ["Model.transaction", (callback: () => Promise<unknown>) => Item.transaction(callback)],
      [
        "transaction of Objection",
        (callback: () => Promise<unknown>) => objection.transaction(Item.knex(), callback),
      ],
    ])("%s", (_, transaction) => {
      test("commits the queries of every library and resolves with the result", () =>
        withTable(async () => {
          const result = await transaction(async () => {
            expect(database.isInTransaction()).toBe(true)
            await insertWithAll()
            return 42
          })
          expect(result).toBe(42)
          expect(await readNames()).toEqual(names)
        }))

      test("rolls back the queries of every library and rejects with the error", () =>
        withTable(async () => {
          await expect(
            Promise.resolve(
              transaction(async () => {
                await insertWithAll()
                expect(await readNames()).toEqual(names)
                throw failure
              }),
            ),
          ).rejects.toBe(failure)
          expect(await readNames()).toEqual([])
        }))

      test("rolls back a nested transaction alone", () =>
        withTable(async () => {
          await transaction(async () => {
            await insertWithKern("outer")
            const nested = Item.transaction(async trx => {
              await Item.query(trx).insert({ name: "inner" })
              throw failure
            })
            expect(await getRejection(nested)).toBe(failure)
            await knex.transaction(async trx => {
              await trx("kern_knex_item").insert({ name: "kept" })
            })
          })
          expect(await readNames()).toEqual(["kept", "outer"])
        }))

      test("rolls back the tables of the schema builder", () =>
        withTable(async () => {
          const result = transaction(async () => {
            await knex.schema.createTable("kern_knex_created", table => {
              table.increments("id")
              table.jsonb("data").index()
            })
            expect(await knex.schema.hasTable("kern_knex_created")).toBe(true)
            throw failure
          })
          expect(await getRejection(result)).toBe(failure)
          expect(await knex.schema.hasTable("kern_knex_created")).toBe(false)
        }))
    })

    test.each([[new Error("failure")], ["text"], [{ ok: false }], [null], [0]])(
      "trx.rollback(%p) rolls back and rejects with the value",
      value =>
        withTable(async () => {
          let rejected: { reason: unknown } | undefined
          await knex
            .transaction(async trx => {
              await trx("kern_knex_item").insert({ name: "a" })
              return trx.rollback(value)
            })
            .catch(reason => (rejected = { reason }))
          expect(rejected).toEqual({ reason: value })
          expect(rejected!.reason).toBe(value)
          expect(await readNames()).toEqual([])
        }),
    )

    test("trx.rollback() without a value rolls back and resolves", () =>
      withTable(async () => {
        const result = await knex.transaction(async trx => {
          await trx("kern_knex_item").insert({ name: "a" })
          await trx.rollback()
          return "ignored"
        })
        expect(result).toBeUndefined()
        expect(await readNames()).toEqual([])
        await knex.transaction(async trx => {
          await trx("kern_knex_item").insert({ name: "outer" })
          await trx.transaction(async nested => {
            await nested("kern_knex_item").insert({ name: "nested" })
            await nested.rollback()
          })
        })
        expect(await readNames()).toEqual(["outer"])
      }))

    test("trx.rollback() rejects with doNotRejectOnRollback: false", () =>
      withTable(async () => {
        await expect(
          Promise.resolve(
            knex.transaction(
              async trx => {
                await trx("kern_knex_item").insert({ name: "a" })
                await trx.rollback()
              },
              { doNotRejectOnRollback: false },
            ),
          ),
        ).rejects.toEqual(new Error("Transaction rejected with non-error: undefined"))
        expect(await readNames()).toEqual([])
      }))

    test("trx.commit(value) commits, resolves with the value, and ends trx", () =>
      withTable(async () => {
        // The result of the transaction settles at `commit`, so the code after it reports through its own promise.
        const afterCommit = Promise.withResolvers<unknown>()
        const result = await knex.transaction(async trx => {
          await trx("kern_knex_item").insert({ name: "a" })
          await trx.commit("value")
          const completed = trx.isCompleted()
          const [lateQuery] = await Promise.allSettled([
            trx("kern_knex_item").insert({ name: "b" }),
          ])
          await trx.rollback(new Error("late"))
          afterCommit.resolve({ completed, lateQuery })
          return "ignored"
        })
        expect(result).toBe("value")
        expect(await afterCommit.promise).toEqual({
          completed: true,
          lateQuery: {
            status: "rejected",
            reason: expect.objectContaining({
              message: expect.stringContaining("Transaction query already complete"),
            }),
          },
        })
        expect(await readNames()).toEqual(["a"])
      }))

    test("a rejected COMMIT rejects the transaction", () =>
      withTable(async () => {
        await expect(
          Promise.resolve(
            knex.transaction(trx => trx("kern_knex_item").insert([{ name: "a" }, { name: "a" }])),
          ),
        ).rejects.toMatchObject({ code: "23505", table: "kern_knex_item" })
        expect(await readNames()).toEqual([])
      }))

    test("continues after a failed query of a nested transaction", () =>
      withTable(async () => {
        await knex.transaction(async trx => {
          await expect(
            Promise.resolve(trx.transaction(nested => nested.raw("SELECT 1 / 0"))),
          ).rejects.toMatchObject({ code: "22012" })
          await trx("kern_knex_item").insert({ name: "a" })
        })
        expect(await readNames()).toEqual(["a"])
      }))

    test("rejects a write of a read-only transaction and of a nested one, after which the transaction writes", () =>
      withTable(async () => {
        // PostgreSQL lets a read-only transaction change the rows of a temporary table, so the write creates a table.
        const write = (trx: Knex.Transaction) =>
          trx.schema.createTable("kern_knex_created", table => void table.integer("id"))
        await expect(
          Promise.resolve(knex.transaction(write, { readOnly: true })),
        ).rejects.toMatchObject({ code: "25006" })
        await knex.transaction(async trx => {
          await expect(
            Promise.resolve(trx.transaction(write, { readOnly: true })),
          ).rejects.toMatchObject({ code: "25006" })
          await write(trx)
          expect(await trx.schema.hasTable("kern_knex_created")).toBe(true)
          await trx.schema.dropTable("kern_knex_created")
        })
      }))

    // Knex resolves such a transaction, although PostgreSQL rolls it back.
    test("rejects when the callback caught the error of a failed query", () =>
      withTable(async () => {
        const result = knex.transaction(async trx => {
          await trx("kern_knex_item").insert({ name: "a" })
          await Promise.resolve(trx.raw("SELECT 1 / 0")).catch(() => {})
        })
        await expect(Promise.resolve(result)).rejects.toThrow("Transaction was rolled back")
        expect(await readNames()).toEqual([])
      }))

    test("a builder that an async function returns after an await stays in its transaction", () =>
      withTable(async () => {
        async function defer<T>(build: () => T): Promise<Awaited<T>> {
          await Promise.resolve()
          return build() as Awaited<T>
        }
        const result = knex.transaction(async () => {
          await defer(() => Item.query().insert({ name: "objection" }))
          await defer(() => knex("kern_knex_item").insert({ name: "knex" }))
          await defer(() => knex.raw("INSERT INTO kern_knex_item (name) VALUES ('raw')"))
          await defer(() => knex.schema.alterTable("kern_knex_item", table => table.text("extra")))
          expect(await defer(() => Item.query().resultSize())).toBe(3)
          throw failure
        })
        expect(await getRejection(result)).toBe(failure)
        expect(await Item.query()).toEqual([])
        expect(await knex.schema.hasColumn("kern_knex_item", "extra")).toBe(false)
      }))

    test("parallel transactions run on connections of their own", async () => {
      let started = 0
      const { promise: bothStarted, resolve } = Promise.withResolvers<void>()
      const readScope = async (trx: Knex.Transaction, name: string) => {
        await trx.raw("SELECT set_config('kern.knex', ?, true)", [name])
        // Both hold their connections at once, or the pool could give one the connection of the other.
        if (++started === 2) resolve()
        await bothStarted
        const { rows } = await knex.raw(
          "SELECT current_setting('kern.knex') AS name, pg_backend_pid() AS pid",
        )
        return rows[0] as { name: string; pid: number }
      }
      const [scope1, scope2] = await Promise.all(
        ["a", "b"].map(name => knex.transaction(trx => readScope(trx, name))),
      )
      expect([scope1!.name, scope2!.name]).toEqual(["a", "b"])
      expect(scope1!.pid).not.toBe(scope2!.pid)
    })
  })
})
