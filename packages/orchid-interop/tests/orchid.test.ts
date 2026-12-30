import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"

import type {
  OrchidInstanceOptions,
  OrchidInterop,
  OrchidInteropOptions,
} from "@kern-orm/orchid-interop"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { postgresJsCodecs } from "@kern-orm/orchid-interop/codecs/postgres-js"
import type { StatementEvent } from "kern-db"
import { identifier } from "kern-db"
import { createTestHelpers, waitForLockedStatement } from "kern-db/testing"
import { bindSchema, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"
import type { OrchidORM, OrmTableThunks } from "orchid-orm"
import {
  AfterCommitError,
  createBaseTable,
  QueryError,
  testTransaction as orchidTestTransaction,
} from "orchid-orm"

const BaseTable = createBaseTable()
class ItemTable extends BaseTable {
  override readonly table = "kern_orchid_item"
  override columns = this.setColumns(t => ({
    id: t.integer().primaryKey(),
    name: t.text(),
  }))
  relations = {
    children: this.hasMany(() => ChildTable, { columns: ["id"], references: ["itemId"] }),
  }
}
class ChildTable extends BaseTable {
  override readonly table = "kern_orchid_child"
  override columns = this.setColumns(t => ({
    id: t.integer().primaryKey(),
    itemId: t.integer(),
  }))
  relations = {
    item: this.belongsTo(() => ItemTable, { columns: ["itemId"], references: ["id"] }),
  }
}
const tables = { item: ItemTable, child: ChildTable }
const schema = defineSchema({
  item: declareTable("kern_orchid_item", {
    id: t.integer.primaryKey(),
    name: t.text,
  }),
})

const { DATABASE_URL } = process.env

/** Shared database with one Orchid instance. */
type Connected<T extends OrmTableThunks> = OrchidInterop & { orchid: OrchidORM<T> }

/** Connects a database with one Orchid instance for `tables`. */
async function connect<T extends OrmTableThunks>(
  tables: T,
  options?: Partial<OrchidInteropOptions>,
  orchidOptions?: OrchidInstanceOptions,
): Promise<Connected<T>> {
  const interop = await createOrchidInterop({
    connection: { databaseURL: DATABASE_URL },
    codecs: postgresJsCodecs(),
    ...options,
  })
  return { ...interop, orchid: interop.createOrchid(tables, orchidOptions) }
}

describe.skipIf(!DATABASE_URL)("Orchid adapter", () => {
  let interop: Connected<typeof tables>
  const logged: string[] = []
  const events: StatementEvent[] = []
  beforeAll(async () => {
    interop = await connect(
      tables,
      { database: { onStatement: event => void events.push(event) } },
      { logger: { log: message => void logged.push(message), warn() {}, error() {} } },
    )
  })
  afterAll(async () => {
    await interop?.database.close()
  })

  const createTables =
    'CREATE TEMP TABLE kern_orchid_item (id integer PRIMARY KEY, name text NOT NULL); CREATE TEMP TABLE kern_orchid_child (id integer PRIMARY KEY, "itemId" integer REFERENCES kern_orchid_item)'
  async function withTable(callback: () => Promise<void>, database = interop.database) {
    await database.session(async () => {
      await database.script(createTables)
      try {
        await callback()
      } finally {
        await database.script("DROP TABLE kern_orchid_child; DROP TABLE kern_orchid_item")
      }
    })
  }

  test("ordinary Orchid CRUD and Kern queries share the configured connection", () =>
    withTable(async () => {
      const { database, orchid } = interop
      const db = bindSchema(schema, database)
      expect(await orchid.item.create({ id: 1, name: "Orchid" })).toEqual({ id: 1, name: "Orchid" })
      expect(await db.item.where({ id: 1 }).select("name")).toEqual([{ name: "Orchid" }])
      await db.item.insert({ id: 2, name: "Kern" })
      expect(await orchid.item.find(2).update({ name: "updated" })).toEqual(1)
      expect(await orchid.item.order("id").pluck("name")).toEqual(["Orchid", "updated"])
      expect(
        await orchid.$queryArrays`SELECT id, name FROM kern_orchid_item ORDER BY id`,
      ).toMatchObject({
        rows: [
          [1, "Orchid"],
          [2, "updated"],
        ],
      })
      expect(await orchid.item.find(1).delete()).toBe(1)
      expect(await db.item.select("id")).toEqual([{ id: 2 }])
      expect(await orchid.item.none()).toEqual([])
    }))

  test("onStatement of the database receives the queries of both ORMs with their values", () =>
    withTable(async () => {
      const db = bindSchema(schema, interop.database)
      events.length = 0

      await interop.orchid.$transaction(async () => {
        await interop.orchid.item.insert({ id: 1, name: "Orchid" })
        await db.item.insert({ id: 2, name: "Kern" })
      })
      await expect(
        (async () => {
          await interop.orchid.item.insert({ id: 1, name: "Again" })
        })(),
      ).rejects.toThrow()

      expect(
        events.map(({ kind, parameters, count, error }) => ({
          kind,
          parameters,
          count,
          failed: error !== undefined,
        })),
      ).toEqual([
        { kind: "transaction", parameters: [], count: 0, failed: false },
        { kind: "query", parameters: [1, "Orchid"], count: 1, failed: false },
        { kind: "query", parameters: ["2", "Kern"], count: 1, failed: false },
        { kind: "transaction", parameters: [], count: 0, failed: false },
        { kind: "query", parameters: [1, "Again"], count: undefined, failed: true },
      ])
    }))

  test("nested writes, relation reads, and automatic hook transactions use Kern", () =>
    withTable(async () => {
      const { database, orchid } = interop
      await orchid.item.create({ id: 1, name: "parent", children: { create: [{ id: 10 }] } })
      expect(await orchid.item.select("id", { children: q => q.children.select("id") })).toEqual([
        { id: 1, children: [{ id: 10 }] },
      ])
      await expect(
        Promise.resolve(
          orchid.item
            .afterCreate(["id"], async () => {
              expect(database.isInTransaction()).toBe(true)
              await database.query`INSERT INTO kern_orchid_item VALUES (3, 'from hook')`
              throw new Error("hook failed")
            })
            .create({ id: 2, name: "hook" }),
        ),
      ).rejects.toThrow("hook failed")
      expect(await orchid.item.pluck("id")).toEqual([1])
    }))

  for (const owner of ["Kern", "Orchid"] as const) {
    test(`${owner} commits both ORMs and returns the callback value`, () =>
      withTable(async () => {
        const { database, orchid } = interop
        const db = bindSchema(schema, database)
        const transaction =
          owner === "Kern" ? database.transaction : orchid.$transaction.bind(orchid)
        expect(
          await transaction(async () => {
            expect(database.isInTransaction()).toBe(true)
            expect(orchid.$isInTransaction()).toBe(true)
            expect(orchid.item.isInTransaction()).toBe(true)
            await orchid.item.create({ id: 1, name: "Orchid" })
            await db.item.insert({ id: 2, name: "Kern" })
            return 42
          }),
        ).toBe(42)
        expect(orchid.$isInTransaction()).toBe(false)
        expect(await orchid.item.order("id").pluck("id")).toEqual([1, 2])
      }))

    test(`${owner} rolls back both ORMs`, () =>
      withTable(async () => {
        const { database, orchid } = interop
        const db = bindSchema(schema, database)
        const transaction =
          owner === "Kern" ? database.transaction : orchid.$transaction.bind(orchid)
        const failure = new Error("rollback both")
        await expect(
          transaction(async () => {
            await orchid.item.create({ id: 1, name: "Orchid" })
            await db.item.insert({ id: 2, name: "Kern" })
            throw failure
          }),
        ).rejects.toBe(failure)
        expect(await orchid.item.count()).toBe(0)
      }))

    test(`${owner} nests the other ORM with a savepoint and continues after rollback`, () =>
      withTable(async () => {
        const { database, orchid } = interop
        const outer = owner === "Kern" ? database.transaction : orchid.$transaction.bind(orchid)
        const inner = owner === "Kern" ? orchid.$transaction.bind(orchid) : database.transaction
        await outer(async () => {
          await orchid.item.create({ id: 1, name: "outer" })
          await expect(
            inner(async () => {
              await orchid.item.create({ id: 2, name: "inner" })
              await database.query`INSERT INTO kern_orchid_item VALUES (3, 'Kern')`
              await orchid.item.create({ id: 1, name: "duplicate" })
            }),
          ).rejects.toMatchObject({ code: "23505" })
          expect(await orchid.item.order("id").pluck("id")).toEqual([1])
          await inner(async () => {
            await orchid.item.create({ id: 4, name: "committed" })
          })
        })
        expect(await orchid.item.order("id").pluck("id")).toEqual([1, 4])
      }))
  }

  test("ensureTransaction joins either owner and starts outside a transaction, including withOptions", () =>
    withTable(async () => {
      const { database, orchid } = interop
      for (const transaction of [database.transaction, orchid.$transaction.bind(orchid)]) {
        await transaction(async () => {
          await orchid.$ensureTransaction(async () => {
            expect(database.isInTransaction()).toBe(true)
            // Starting a sibling would reject if ensureTransaction opened a savepoint.
            await Promise.all([
              orchid.item.count(),
              database.ensureTransaction(async () => orchid.item.count()),
            ])
          })
        })
      }
      await orchid.$withOptions({ log: false }, () =>
        orchid.$ensureTransaction(async () => {
          expect(database.isInTransaction()).toBe(true)
          await orchid.item.create({ id: 1, name: "ensured" })
        }),
      )
    }))

  test("passes isolation and rejects incompatible nested isolation", async () => {
    const { database, orchid } = interop
    await orchid.$transaction("SERIALIZABLE", async () => {
      expect(
        await database.query`SELECT current_setting('transaction_isolation')`.get(t.text),
      ).toBe("serializable")
      await expect(orchid.$transaction("READ COMMITTED", async () => {})).rejects.toThrow(
        "isolation",
      )
    })
  })

  test("passes readOnly and deferrable, also of a nested transaction, after which the transaction writes", async () => {
    const { database, orchid } = interop
    const getModes = async () => ({
      readOnly: await database.query`SELECT current_setting('transaction_read_only')`.get(t.text),
      deferrable: await database.query`SELECT current_setting('transaction_deferrable')`.get(
        t.text,
      ),
    })
    // PostgreSQL lets a read-only transaction change the rows of a temporary table, so the write creates a table.
    const write = () =>
      orchid.$query`CREATE TEMP TABLE kern_orchid_mode (id integer) ON COMMIT DROP`

    expect(
      await orchid.$transaction(
        { level: "SERIALIZABLE", readOnly: true, deferrable: true },
        getModes,
      ),
    ).toEqual({ readOnly: "on", deferrable: "on" })
    await expect(
      orchid.$transaction({ readOnly: true }, async () => {
        await write()
      }),
    ).rejects.toMatchObject({ code: "25006" })
    await orchid.$transaction(async () => {
      expect(await orchid.$transaction({ readOnly: true, deferrable: true }, getModes)).toEqual({
        readOnly: "on",
        deferrable: "off",
      })
      await expect(
        orchid.$transaction({ readOnly: true }, async () => {
          await write()
        }),
      ).rejects.toMatchObject({ code: "25006" })
      await write()
      expect((await getModes()).readOnly).toBe("off")
    })
  })

  test("passes an explicit false of readOnly and deferrable, and rejects a nested one with readOnly: false in a read-only transaction", async () => {
    const { orchid } = interop
    events.length = 0
    await orchid.$transaction({ readOnly: false, deferrable: false }, async () => {})
    expect(events.map(({ text }) => text)).toEqual(["BEGIN READ WRITE NOT DEFERRABLE", "COMMIT"])

    let called = false
    await orchid.$transaction({ readOnly: true }, async () => {
      await expect(
        orchid.$transaction({ readOnly: false }, async () => {
          called = true
        }),
      ).rejects.toMatchObject({ code: "25001" })
      await orchid.$query`SELECT 1`
    })
    expect(called).toBe(false)
  })

  test("preserves Orchid's query error fields", () =>
    withTable(async () => {
      const { orchid } = interop
      await orchid.item.create({ id: 1, name: "exists" })
      try {
        await orchid.item.create({ id: 1, name: "duplicate" })
        throw new Error("expected a duplicate")
      } catch (error) {
        expect(error).toBeInstanceOf(QueryError)
        expect(error).toMatchObject({
          code: "23505",
          table: "kern_orchid_item",
          constraint: "kern_orchid_item_pkey",
        })
      }
    }))

  describe("recoverable queries", () => {
    test("catch runs the query outside a transaction and receives its error", () =>
      withTable(async () => {
        const { orchid } = interop
        expect(await orchid.item.create({ id: 1, name: "one" }).catch(() => null)).toEqual({
          id: 1,
          name: "one",
        })
        expect(await orchid.item.find(2).catch(() => null)).toBe(null)
        expect(await orchid.item.order("id").pluck("id")).toEqual([1])
      }))

    for (const owner of ["Kern", "Orchid"] as const) {
      test(`${owner} transaction continues after caught failures`, () =>
        withTable(async () => {
          const { database, orchid } = interop
          const transaction =
            owner === "Kern" ? database.transaction : orchid.$transaction.bind(orchid)
          await transaction(async () => {
            await orchid.item.create({ id: 1, name: "outer" })
            expect(
              await orchid.item.create({ id: 1, name: "duplicate" }).catch(error => error),
            ).toMatchObject({ code: "23505" })
            expect(
              await orchid.item
                .create({ id: 1, name: "duplicate" })
                .catchUniqueError(error => error.constraint),
            ).toBe("kern_orchid_item_pkey")
            await expect(
              Promise.resolve(orchid.item.create({ id: 1, name: "duplicate" }).recoverable()),
            ).rejects.toBeInstanceOf(QueryError)
            await orchid.item.create({ id: 2, name: "after" })
          })
          expect(await orchid.item.order("id").pluck("id")).toEqual([1, 2])
        }))
    }

    test("an orCreate of none() recovers its statement in a nested Kern transaction and rejects selecting relations", () =>
      withTable(async () => {
        const { database, orchid } = interop
        const create = (name: string) =>
          orchid.item.findBy({ id: 1 }).none().orCreate({ id: 1, name })
        await database.transaction(async () => {
          await create("created").recoverable()
          const createMarked = (name: string) =>
            orchid.item.findBy({ id: 4 }).none().recoverable().orCreate({ id: 4, name })
          await createMarked("marked")
          await expect(Promise.resolve(createMarked("duplicate"))).rejects.toMatchObject({
            code: "23505",
          })
          expect(await create("duplicate").catchUniqueError(error => error.constraint)).toBe(
            "kern_orchid_item_pkey",
          )
          await expect(
            Promise.resolve(
              orchid.item
                .findBy({ id: 3 })
                .none()
                .select("id", { children: q => q.children.select("id") })
                .orCreate({ id: 3, name: "relations" })
                .recoverable(),
            ),
          ).rejects.toThrow("recoverable writes of .none() that select relations")
          // The savepoint covers only the statement, so a failure of the transform keeps the row, as in Orchid.
          const failure = new Error("transform failed")
          expect(
            await orchid.item
              .findBy({ id: 5 })
              .none()
              .orCreate({ id: 5, name: "transformed" })
              .transform(() => {
                throw failure
              })
              .catch(error => error),
          ).toBe(failure)
          await orchid.item.create({ id: 2, name: "after" })
        })
        expect(await orchid.item.order("id").pluck("name")).toEqual([
          "created",
          "after",
          "marked",
          "transformed",
        ])
      }))

    test("rolls back every statement of a failed nested write", () =>
      withTable(async () => {
        const { database, orchid } = interop
        await database.transaction(async () => {
          await orchid.item.create({ id: 1, name: "outer" })
          await expect(
            orchid.item
              .create({ id: 2, name: "parent", children: { create: [{ id: 10 }, { id: 10 }] } })
              .catch(error => Promise.reject(error)),
          ).rejects.toMatchObject({ code: "23505" })
        })
        expect(await orchid.item.pluck("id")).toEqual([1])
        expect(await orchid.child.count()).toBe(0)
      }))
  })

  describe("after-commit hooks", () => {
    const calls: string[] = []
    const errors: unknown[] = []
    let onChildren = () => {}
    class HookedItemTable extends BaseTable {
      override readonly table = "kern_orchid_item"
      override columns = this.setColumns(t => ({
        id: t.integer().primaryKey(),
        name: t.text(),
      }))
      relations = {
        children: this.hasMany(() => HookedChildTable, { columns: ["id"], references: ["itemId"] }),
      }
      init() {
        this.afterCreateCommit(["name"], records => {
          calls.push(`table: ${records.map(({ name }) => name).join()}`)
        })
      }
    }
    class HookedChildTable extends BaseTable {
      override readonly table = "kern_orchid_child"
      override columns = this.setColumns(t => ({
        id: t.integer().primaryKey(),
        itemId: t.integer(),
      }))
      init() {
        this.afterCreateCommit(["id"], records => {
          calls.push(`child table: ${records.map(({ id }) => id).join()}`)
          onChildren()
        })
      }
    }
    const hookedTables = { item: HookedItemTable, child: HookedChildTable }
    let hooked: Connected<typeof hookedTables>
    beforeAll(async () => {
      hooked = await connect(hookedTables, {
        database: { onAfterCommitError: error => void errors.push(error) },
      })
    })
    beforeEach(() => {
      calls.length = 0
      errors.length = 0
      onChildren = () => {}
    })
    afterAll(async () => {
      await hooked?.database.close()
    })

    const withHookedTable = (callback: () => Promise<void>) => withTable(callback, hooked.database)

    test.each(["Kern", "Orchid"])(
      "run in the order in which they were added once a transaction of %s commits, before it resolves",
      owner =>
        withHookedTable(async () => {
          const { database, orchid } = hooked
          const run = async () => {
            orchid.$afterCommit(async () => {
              calls.push(
                `$afterCommit: ${database.isInTransaction()}, ${await orchid.item.count()}`,
              )
            })
            await orchid.item
              .afterSaveCommit(["id"], ([record]) => void calls.push(`query: ${record!.id}`))
              .insert({ id: 1, name: "a" })
            await orchid.item
              .find(1)
              .afterUpdateCommit(["name"], ([record]) => void calls.push(`update: ${record!.name}`))
              .update({ name: "b" })
            await orchid.item
              .find(1)
              .afterDeleteCommit(["name"], ([record]) => void calls.push(`delete: ${record!.name}`))
              .delete()
            expect(calls).toEqual([])
          }

          await (owner === "Kern" ? database.transaction(run) : orchid.$transaction(run))

          expect(calls).toEqual([
            "$afterCommit: false, 0",
            "table: a",
            "query: 1",
            "update: b",
            "delete: b",
          ])
        }),
    )

    test("a transaction of Orchid runs the callbacks of afterCommit of the database after its commit, without those of a nested one that rolls back", () =>
      withTable(async () => {
        const { database, orchid } = interop
        const calls: string[] = []
        const add = (name: string) =>
          database.afterCommit(async () => {
            calls.push(`${name}: ${await orchid.item.count()}`)
          })
        const failure = new Error("failure")

        await orchid.$transaction(async () => {
          await orchid.item.insert({ id: 1, name: "committed" })
          add("transaction")
          const nested = orchid.$transaction(async () => {
            add("nested")
            throw failure
          })
          await expect(nested).rejects.toBe(failure)
          expect(calls).toEqual([])
        })

        expect(calls).toEqual(["transaction: 1"])
      }))

    test("follow the transaction, not $withOptions, which surrounds it or runs in it", () =>
      withHookedTable(async () => {
        const { orchid } = hooked

        await orchid.$withOptions({ log: false }, async () => {
          await orchid.$transaction(() =>
            orchid.$withOptions({ log: false }, async () => {
              orchid.$afterCommit(() => void calls.push("in the transaction"))
              await orchid.item.insert({ id: 1, name: "a" })
              await Promise.resolve()
              expect(calls).toEqual([])
            }),
          )
          expect(calls).toEqual(["in the transaction", "table: a"])

          orchid.$afterCommit(() => void calls.push("after the transaction"))
          await Promise.resolve()
          expect(calls).toEqual(["in the transaction", "table: a", "after the transaction"])
        })
      }))

    test("of the tables of a nested write run together, with one AfterCommitError", () =>
      withHookedTable(async () => {
        const { orchid } = hooked
        const bothStarted = Promise.withResolvers<void>()
        const caught: AfterCommitError[] = []

        await orchid.$transaction(async () => {
          await orchid.item
            .afterCreateCommit([], async function notify() {
              // The hook of the child table resolves it, which would never start if it waited for this hook.
              await bothStarted.promise
              throw new Error("hook")
            })
            .catchAfterCommitError(error => void caught.push(error))
            .create({
              id: 1,
              name: "parent",
              children: { create: [{ id: 10 }, { id: 11 }] },
            })
          onChildren = bothStarted.resolve
          expect(calls).toEqual([])
        })

        expect(calls).toEqual(["table: parent", "child table: 10,11"])
        expect(caught).toHaveLength(1)
        expect(caught[0]!.hookResults.map(({ status }) => status).sort()).toEqual([
          "fulfilled",
          "fulfilled",
          "rejected",
        ])
      }))

    test("of a query that starts a transaction for its other hooks run before the query resolves", () =>
      withHookedTable(async () => {
        const { database, orchid } = hooked

        await orchid.item
          .afterCreate([], () => void calls.push(`afterCreate: ${database.isInTransaction()}`))
          .insert({ id: 1, name: "a" })

        expect(calls).toEqual(["afterCreate: true", "table: a"])
      }))

    test("do not run when their transaction, a nested one, or their recovered query rolls back", () =>
      withHookedTable(async () => {
        const { database, orchid } = hooked
        const failure = new Error("failure")
        const fail = async (id: number) => {
          orchid.$afterCommit(() => void calls.push("$afterCommit"))
          await orchid.item.insert({ id, name: "dropped" })
          throw failure
        }

        await expect(orchid.$transaction(() => fail(1))).rejects.toBe(failure)
        await orchid.$transaction(async () => {
          await expect(orchid.$transaction(() => fail(1))).rejects.toBe(failure)
          await expect(database.transaction(() => fail(1))).rejects.toBe(failure)
          await expect(
            Promise.resolve(
              orchid.item
                .create({ id: 1, name: "recovered" })
                .transform(() => {
                  throw failure
                })
                .recoverable(),
            ),
          ).rejects.toBe(failure)
          await orchid.item.insert({ id: 1, name: "kept" })
        })

        expect(calls).toEqual(["table: kept"])
      }))

    test("of a recoverable write of none() run when its row is kept, also when its transform throws", () =>
      withHookedTable(async () => {
        const { orchid } = hooked
        const failure = new Error("transform")
        const create = (id: number, name: string) =>
          orchid.item.findBy({ id }).none().orCreate({ id, name }).recoverable()

        await orchid.$transaction(async () => {
          await create(1, "created")
          await expect(Promise.resolve(create(1, "duplicate"))).rejects.toMatchObject({
            code: "23505",
          })
          await expect(
            Promise.resolve(
              create(2, "transformed").transform(() => {
                throw failure
              }),
            ),
          ).rejects.toBe(failure)
          expect(calls).toEqual([])
        })

        expect(await orchid.item.order("id").pluck("id")).toEqual([1, 2])
        expect(calls).toEqual(["table: created", "table: transformed"])
      }))

    test("run outside a transaction as in Orchid: after the statement, without the query waiting for them", () =>
      withHookedTable(async () => {
        const { orchid } = hooked
        const queryResolved = Promise.withResolvers<void>()
        const caught = Promise.withResolvers<AfterCommitError>()

        orchid.$afterCommit(() => void calls.push("$afterCommit"))
        expect(calls).toEqual([])
        await orchid.item
          .afterCreateCommit([], async () => {
            await queryResolved.promise
            throw new Error("hook")
          })
          .catchAfterCommitError(caught.resolve)
          .insert({ id: 1, name: "a" })
        queryResolved.resolve()

        expect(await caught.promise).toBeInstanceOf(AfterCommitError)
        expect(calls).toEqual(["$afterCommit", "table: a"])
        expect(errors).toEqual([])
      }))

    test("pass their errors to onAfterCommitError without rejecting the transaction", () =>
      withHookedTable(async () => {
        const { orchid } = hooked
        const standaloneError = new Error("standalone")
        const queryError = new Error("query")

        expect(
          await orchid.$transaction(async () => {
            orchid.$afterCommit(() => {
              throw standaloneError
            })
            await orchid.item
              .afterCreateCommit(["id"], function notify() {
                throw queryError
              })
              .insert({ id: 1, name: "a" })
            return "committed"
          }),
        ).toBe("committed")

        expect(calls).toEqual(["table: a"])
        expect(errors).toEqual([standaloneError, expect.any(AfterCommitError)])
        expect(errors[1]).toMatchObject({
          result: [{ id: 1, name: "a" }],
          hookResults: expect.arrayContaining([
            { status: "fulfilled", value: undefined, name: "" },
            { status: "rejected", reason: queryError, name: "notify" },
          ]),
        })
      }))

    test("pass their errors to every catchAfterCommitError of their query, and the errors of those to onAfterCommitError", () =>
      withHookedTable(async () => {
        const { orchid } = hooked
        const hookError = new Error("hook")
        const handlerError = new Error("handler")
        const slowHandlerError = new Error("slow handler")
        const caught: AfterCommitError[] = []

        await orchid.$transaction(async () => {
          orchid.$afterCommit(() => {
            throw hookError
          })
          await orchid.item
            .afterCreateCommit([], async () => {
              throw hookError
            })
            .catchAfterCommitError(() => {
              throw handlerError
            })
            .catchAfterCommitError(async error => {
              // The transaction waits for the handler, although the first one has already failed.
              await orchid.item.count()
              caught.push(error)
              throw slowHandlerError
            })
            .insert({ id: 1, name: "a" })
        })

        expect(caught).toHaveLength(1)
        expect(caught[0]!.hookResults.map(({ status }) => status).sort()).toEqual([
          "fulfilled",
          "rejected",
        ])
        expect(errors).toEqual([hookError, expect.any(AggregateError)])
        expect((errors[1] as AggregateError).errors).toEqual([handlerError, slowHandlerError])
      }))

    test("run in a test transaction after the outermost transaction of the tested code", async () => {
      const { database, orchid } = await connect(hookedTables, { database: { test: true } })
      try {
        const { testTransaction } = createTestHelpers(database, { before() {}, after() {} })
        await testTransaction(async () => {
          await database.script(
            "CREATE TEMP TABLE kern_orchid_item (id integer PRIMARY KEY, name text NOT NULL)",
          )
          await orchid.$transaction(async () => {
            await orchid.$transaction(async () => {
              await orchid.item.insert({ id: 1, name: "a" })
              orchid.$afterCommit(async () => {
                calls.push(`$afterCommit: ${await orchid.item.count()}`)
              })
            })
            expect(calls).toEqual([])
          })
          expect(calls).toEqual(["table: a", "$afterCommit: 1"])
        })
      } finally {
        await database.close()
      }
    })
  })

  test("returned thenables after await retain the transaction in Bun and Node", () =>
    withTable(async () => {
      const { database, orchid } = interop
      const getQuery = async () => {
        await Promise.resolve()
        return orchid.item.create({ id: 1, name: "returned" })
      }
      await expect(
        database.transaction(async () => {
          expect(await getQuery()).toEqual({ id: 1, name: "returned" })
          throw new Error("rollback")
        }),
      ).rejects.toThrow("rollback")
      expect(await orchid.item.count()).toBe(0)
    }))

  test("keeps the schema and log options of a transaction for a query that its callback returns without awaiting it", async () => {
    const { database, orchid } = interop
    const rollback = new Error("roll back the schema")
    const schema = `kern_orchid_direct_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`
    logged.length = 0
    await expect(
      database.transaction(async () => {
        await database.query`CREATE SCHEMA ${identifier(schema)}`
        await database.query`CREATE TABLE ${identifier(schema)}.kern_orchid_item (name text NOT NULL)`
        await database.query`INSERT INTO ${identifier(schema)}.kern_orchid_item VALUES (${schema})`
        const name = await orchid.$transaction(
          { schema, log: true },
          // The types of Orchid ORM reject a callback that returns a query rather than a promise, which untyped code can still pass.
          (() => orchid.item.get("name")) as unknown as () => Promise<string>,
        )
        expect(name).toBe(schema)
        expect(logged).toEqual(
          expect.arrayContaining([expect.stringContaining(`"${schema}"."kern_orchid_item"`)]),
        )
        throw rollback
      }),
    ).rejects.toBe(rollback)
  })

  test("rejects parent queries during an active savepoint and late queries after it", () =>
    withTable(async () => {
      const { database, orchid } = interop
      const started = Promise.withResolvers<void>()
      const release = Promise.withResolvers<void>()
      let late!: Promise<unknown>
      const invokeLate = Promise.withResolvers<void>()
      await database.transaction(async () => {
        const child = orchid.$transaction(async () => {
          late = invokeLate.promise.then(() => orchid.item.create({ id: 2, name: "late" }))
          started.resolve()
          await release.promise
        })
        await started.promise
        try {
          await expect(
            Promise.resolve(orchid.item.create({ id: 1, name: "parent" })),
          ).rejects.toThrow("nested")
        } finally {
          release.resolve()
        }
        await child
        invokeLate.resolve()
        await expect(late).rejects.toThrow()
        expect(await orchid.item.count()).toBe(0)
      })
    }))

  test("Kern test transactions isolate Orchid and preserve production ensureTransaction semantics", async () => {
    const { database, orchid } = await connect(tables, { database: { test: true } })
    try {
      const { testTransaction } = createTestHelpers(database, { before() {}, after() {} })
      await testTransaction(async () => {
        await database.script(
          "CREATE TEMP TABLE kern_orchid_item (id integer PRIMARY KEY, name text NOT NULL)",
        )
        expect(orchid.$isInTransaction()).toBe(false)
        await orchid.$ensureTransaction(async () => {
          expect(orchid.$isInTransaction()).toBe(true)
          await orchid.item.create({ id: 1, name: "test" })
        })
        expect(orchid.$isInTransaction()).toBe(false)
        expect(await orchid.item.count()).toBe(1)
      })
      await expect(Promise.resolve(orchid.item.count())).rejects.toThrow("test")
      await testTransaction(async () => {
        expect(
          await database.query`SELECT to_regclass('kern_orchid_item')::text`.get(t.text.nullable()),
        ).toBe(null)
      })
    } finally {
      await database.close()
    }
  })

  test("failed automatic Orchid writes roll back inside a Kern test transaction", async () => {
    const { database, orchid } = await connect(tables, { database: { test: true } })
    try {
      const { testTransaction } = createTestHelpers(database, { before() {}, after() {} })
      await testTransaction(async () => {
        await database.script(createTables)
        await expect(
          Promise.resolve(
            orchid.item
              .afterCreate(["id"], async () => {
                expect(database.isInTransaction()).toBe(true)
                throw new Error("hook failed")
              })
              .create({ id: 1, name: "hook" }),
          ),
        ).rejects.toThrow("hook failed")
        await database.query`INSERT INTO kern_orchid_child (id) VALUES (10)`
        await expect(
          Promise.resolve(
            orchid.item.create({ id: 2, name: "parent", children: { create: [{ id: 10 }] } }),
          ),
        ).rejects.toMatchObject({ code: "23505" })
        expect(await orchid.item.count()).toBe(0)
        expect(database.isInTransaction()).toBe(false)
      })
    } finally {
      await database.close()
    }
  })

  describe("tests that commit", () => {
    class TicketTable extends BaseTable {
      override readonly table = "kern_orchid_ticket"
      override columns = this.setColumns(t => ({
        id: t.integer().primaryKey(),
        document: t.json<{ tags: string[] }>(),
        states: t.array(t.enum("kern_orchid_state", ["open", "closed"])),
      }))
    }
    const ticket1 = { id: 1, document: { tags: ["a"] }, states: ["open" as const] }
    const ticket2 = { id: 2, document: { tags: [] }, states: ["closed" as const, "open" as const] }

    let testInterop: Connected<{ ticket: typeof TicketTable }>
    let prepared: unknown
    /** Runs a test that commits, after `beforeAll` creates its database. */
    let runTest: (callback: () => Promise<void>) => Promise<void>

    /** Wraps a function that runs its callback, instead of the `test` of a runner; closing the database drops the copies without the hooks. */
    function createTestRunner(
      { database, connectToDatabase }: Pick<typeof testInterop, "database" | "connectToDatabase">,
      prepare: () => Promise<unknown>,
    ) {
      const { wrapTestWithCommits } = createTestHelpers(database, { before() {}, after() {} })
      return wrapTestWithCommits((callback: () => Promise<void>) => callback(), {
        connect: connectToDatabase,
        prepare,
      })
    }

    beforeAll(async () => {
      testInterop = await connect({ ticket: TicketTable }, { database: { test: true } })
      const { database, orchid } = testInterop
      runTest = createTestRunner(testInterop, async () => {
        await database.script(`
          CREATE TYPE kern_orchid_state AS ENUM ('open', 'closed');
          CREATE TABLE kern_orchid_ticket (
            id integer PRIMARY KEY, document jsonb NOT NULL, states kern_orchid_state[] NOT NULL
          )
        `)
        await orchid.ticket.create(ticket1)
        prepared = await orchid.ticket.find(1)
      })
    })
    afterAll(() => testInterop?.database.close())

    test("run queries with values in prepare, in the test, and in its transactions", () =>
      runTest(async () => {
        const { orchid } = testInterop
        expect(prepared).toEqual(ticket1)
        expect(await orchid.ticket.find(1)).toEqual(ticket1)
        await orchid.$transaction(async () => {
          await orchid.ticket.create(ticket2)
          expect(await orchid.ticket.find(2)).toEqual(ticket2)
        })
        expect(await orchid.ticket.order("id")).toEqual([ticket1, ticket2])
      }))

    test("decode an array of an enum by the types of the database of the test in a query without values", () =>
      runTest(async () => {
        // Its type is not in the database of the pool, whose client would return the text of the array.
        expect(await testInterop.orchid.ticket.pluck("states")).toEqual([["open"]])
      }))

    test("commit transactions of Orchid that wait for the locks of each other", () =>
      runTest(async () => {
        const { database, orchid } = testInterop
        const locked = Promise.withResolvers<void>()
        const release = Promise.withResolvers<void>()
        const transaction1 = orchid.$transaction(async () => {
          await orchid.ticket.find(1).forUpdate()
          locked.resolve()
          await release.promise
          await orchid.ticket.find(1).update({ states: ["closed"] })
        })
        await Promise.race([locked.promise, transaction1])
        const transaction2 = orchid.$transaction(async () => orchid.ticket.find(1).forUpdate())
        const results = Promise.allSettled([transaction1, transaction2])
        try {
          await waitForLockedStatement(database, "FOR UPDATE")
        } finally {
          release.resolve()
          await results
        }
        expect(await results).toEqual([
          { status: "fulfilled", value: undefined },
          { status: "fulfilled", value: { ...ticket1, states: ["closed"] } },
        ])
      }))

    test.each(["the URL", "the startup parameters"])(
      "connect to the database of the test rather than to that of %s",
      async source => {
        const { rows } = await interop.orchid.$query<{
          name: string
        }>`SELECT current_database() AS name`
        const database = rows[0]!.name
        const url = new URL(DATABASE_URL!)
        if (source === "the URL") url.searchParams.set("database", database)
        const connection = source === "the URL" ? {} : { database }
        const named = await connect(tables, {
          connection: { databaseURL: url.href, connection },
          database: { test: true },
        })
        try {
          const runNamedTest = createTestRunner(named, async () => {})
          await runNamedTest(async () => {
            const { rows } = await named.orchid.$query<{
              name: string
            }>`SELECT current_database() AS name`
            expect(rows[0]!.name).toStartWith("kern_test_")
          })
        } finally {
          await named.database.close()
        }
      },
    )
  })

  describe("several instances over one database", () => {
    // Both instances name their table `item`, as a registry of tenants and the tables of a tenant can.
    class ParentTable extends BaseTable {
      override readonly table = "kern_orchid_item"
      override columns = this.setColumns(t => ({
        id: t.integer().primaryKey(),
        name: t.text(),
      }))
    }
    class PartTable extends BaseTable {
      override readonly table = "kern_orchid_child"
      override columns = this.setColumns(t => ({
        id: t.integer().primaryKey(),
        itemId: t.integer(),
      }))
    }
    const logs = { parents: [] as string[], parts: [] as string[] }
    const createOptions = (name: keyof typeof logs): OrchidInstanceOptions => ({
      logger: { log: message => void logs[name].push(message), warn() {}, error() {} },
    })
    const createInstances = ({ createOrchid }: OrchidInterop) => ({
      parents: createOrchid({ item: ParentTable }, createOptions("parents")),
      parts: createOrchid({ item: PartTable }, createOptions("parts")),
    })

    let instances: ReturnType<typeof createInstances>
    beforeAll(() => {
      instances = createInstances(interop)
    })

    test.each(["Kern", "one instance"])(
      "share a transaction of %s, its nested transactions, and its commit",
      owner =>
        withTable(async () => {
          const { parents, parts } = instances
          const db = bindSchema(schema, interop.database)
          const calls: string[] = []
          const failure = new Error("roll back the nested transaction")
          const run = async () => {
            await parents.item.insert({ id: 1, name: "parent" })
            await parts.item.insert({ id: 10, itemId: 1 })
            parts.$afterCommit(() => void calls.push("hook"))
            await expect(
              parts.$transaction(async () => {
                await parents.item.insert({ id: 2, name: "nested" })
                parents.$afterCommit(() => void calls.push("hook of the nested transaction"))
                throw failure
              }),
            ).rejects.toBe(failure)
            expect(await db.item.select("id")).toEqual([{ id: 1 }])
            expect([parents.$isInTransaction(), parts.$isInTransaction()]).toEqual([true, true])
            calls.push("end")
          }
          await (owner === "Kern" ? interop.database.transaction(run) : parents.$transaction(run))
          expect(calls).toEqual(["end", "hook"])
          expect(await parents.item.pluck("id")).toEqual([1])
          expect(await parts.item.pluck("id")).toEqual([10])
        }),
    )

    test("roll back together", () =>
      withTable(async () => {
        const { parents, parts } = instances
        const failure = new Error("roll back")
        await expect(
          parts.$transaction(async () => {
            await parents.item.insert({ id: 1, name: "parent" })
            await parts.item.insert({ id: 10, itemId: 1 })
            throw failure
          }),
        ).rejects.toBe(failure)
        expect([await parents.item.count(), await parts.item.count()]).toEqual([0, 0])
      }))

    test("keep the schema and log of $withOptions and $transaction to the instance that sets them", async () => {
      const { parents, parts } = instances
      const options = { schema: "other", log: true }
      const check = async () => {
        logs.parents.length = logs.parts.length = 0
        expect(JSON.stringify(parents.item.toSQL())).toContain("other")
        expect(JSON.stringify(parts.item.toSQL())).not.toContain("other")
        await parents.$query`SELECT 1`
        await parts.$query`SELECT 1`
        expect([logs.parents.length, logs.parts.length]).toEqual([1, 0])
      }
      await parents.$withOptions(options, check)
      await parents.$transaction(options, check)
    })

    // Orchid ORM 1.79.2 inserted the row into the schema of the query that ran in the hook: https://github.com/romeerez/orchid-orm/issues/923
    test("keep the schema of a query whose hook runs a query of another instance", async () => {
      const { parents, parts } = instances
      // A suffix of the run keeps concurrent runs of the test from waiting for the names of each other's schemas.
      const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12)
      const target = `kern_orchid_target_${suffix}`
      const other = `kern_orchid_other_${suffix}`
      const countItems = (name: string) =>
        interop.database.query`SELECT FROM ${identifier(name)}.kern_orchid_item`
      const rollback = new Error("roll back the schemas")
      await expect(
        parents.$transaction({ schema: target }, async () => {
          for (const name of [target, other]) {
            await interop.database.query`CREATE SCHEMA ${identifier(name)}`
            await interop.database
              .query`CREATE TABLE ${identifier(name)}.kern_orchid_item (id integer, name text)`
          }
          // Only the other schema has the table that the hook reads.
          await interop.database
            .query`CREATE TABLE ${identifier(other)}.kern_orchid_child (id integer, "itemId" integer)`
          let partCount: number | undefined
          await parents.item
            .beforeCreate(async () => {
              partCount = await parts.$withOptions({ schema: other }, async () =>
                parts.item.count(),
              )
            })
            .insert({ id: 1, name: "row" })
          expect(partCount).toBe(0)
          expect([await countItems(target), await countItems(other)]).toEqual([1, 0])
          throw rollback
        }),
      ).rejects.toBe(rollback)
    })

    test("run in a test transaction of the database", async () => {
      const testInterop = await createOrchidInterop({
        codecs: postgresJsCodecs(),
        connection: { databaseURL: DATABASE_URL },
        database: { test: true },
      })
      try {
        const { parents, parts } = createInstances(testInterop)
        const { testTransaction } = createTestHelpers(testInterop.database, {
          before() {},
          after() {},
        })
        await testTransaction(async () => {
          await testInterop.database.script(createTables)
          await parents.item.insert({ id: 1, name: "parent" })
          await parts.$transaction(async () => parts.item.insert({ id: 10, itemId: 1 }))
          expect(await parts.item.count()).toBe(1)
          expect(parents.$isInTransaction()).toBe(false)
        })
      } finally {
        await testInterop.database.close()
      }
    })

    test("reject $close, which would close the database of the others", async () => {
      const { parents, parts } = instances
      await expect(parents.$close()).rejects.toThrow("use database.close")
      expect((await parts.$query`SELECT 1 AS one`).rows).toEqual([{ one: 1 }])
    })
  })

  test("Orchid testTransaction rejects before opening its fallback transaction", async () => {
    const { database, orchid } = await connect(tables)
    try {
      await expect(orchidTestTransaction.start(orchid)).rejects.toThrow("use Kern test helpers")
      expect(database.isInTransaction()).toBe(false)
    } finally {
      await database.close()
    }
  })

  test("rejects the db option of Orchid, which would run the queries on another pool", () => {
    const options = { log: false, db: interop.orchid.$qb }
    // @ts-expect-error Orchid prefers db to the adapter.
    expect(() => interop.createOrchid(tables, options)).toThrow("db option")
  })

  test("concurrent transactions keep separate connections and context", async () => {
    const { database, orchid } = interop
    const ready = Promise.withResolvers<void>()
    // Keeps a rejection of the barrier handled when both sides fail before awaiting it.
    ready.promise.catch(() => {})
    let started = 0
    const run = (name: string, start: <T>(callback: () => Promise<T>) => Promise<T>) =>
      start(async () => {
        await database.query`SELECT set_config('kern.test_owner', ${name}, true)`
        if (++started === 2) ready.resolve()
        await ready.promise
        expect(
          await orchid.$query`SELECT current_setting('kern.test_owner') AS owner`,
        ).toMatchObject({ rows: [{ owner: name }] })
        return (await orchid.$query`SELECT pg_backend_pid() AS pid`).rows[0]!.pid
      }).catch((error: unknown) => {
        // A side that fails before both have started releases the other.
        ready.reject(error)
        throw error
      })
    const [a, b] = await Promise.all([
      run("Kern", database.transaction),
      run("Orchid", callback => orchid.$transaction(callback)),
    ])
    expect(a).not.toBe(b)
  })

  test("concurrent transactions keep their own Orchid schema scopes, which nested transactions restore", async () => {
    const { database, orchid } = interop
    // Each transaction creates its schemas and rolls them back, so a scope that leaks from the other transaction names a schema that does not exist in it.
    const rollback = new Error("roll back the schemas")
    const started = Promise.withResolvers<void>()
    // Keeps a rejection of the barrier handled when both sides fail before awaiting it.
    started.promise.catch(() => {})
    let count = 0
    // A suffix of the run keeps concurrent runs of the test from waiting for the names of each other's schemas.
    const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12)
    const readName = () => orchid.item.get("name")
    const run = (owner: string, start: <T>(callback: () => Promise<T>) => Promise<T>) => {
      const schema = `kern_orchid_${owner}_${suffix}`
      const nested = `${schema}_nested`
      return orchid
        .$withOptions({ schema }, () =>
          start(async () => {
            for (const name of [schema, nested]) {
              await database.query`CREATE SCHEMA ${identifier(name)}`
              await database.query`CREATE TABLE ${identifier(name)}.kern_orchid_item (name text NOT NULL)`
              await database.query`INSERT INTO ${identifier(name)}.kern_orchid_item VALUES (${name})`
            }
            if (++count === 2) started.resolve()
            await started.promise
            expect(await readName()).toBe(schema)
            await database.transaction(async () => {
              expect(await readName()).toBe(schema)
            })
            await orchid.$transaction({ schema: nested }, async () => {
              expect(await readName()).toBe(nested)
            })
            expect(await readName()).toBe(schema)
            const failure = new Error("roll back the nested scope")
            await expect(
              orchid.$transaction({ schema: nested }, async () => {
                expect(await readName()).toBe(nested)
                throw failure
              }),
            ).rejects.toBe(failure)
            expect(await readName()).toBe(schema)
            throw rollback
          }),
        )
        .catch((error: unknown) => {
          // A side that fails before both have started releases the other.
          started.reject(error)
          return error
        })
    }
    expect(
      await Promise.all([
        run("kern", database.transaction),
        run("orchid", callback => orchid.$transaction(callback)),
      ]),
    ).toEqual([rollback, rollback])
  })

  test("rejects unsupported transaction options before writing", () =>
    withTable(async () => {
      const { orchid } = interop
      for (const options of [
        { role: "some_role" },
        { setConfig: { statement_timeout: "1000" } },
        { readOnly: true, role: "some_role" },
      ]) {
        let called = false
        events.length = 0
        await expect(
          orchid.$transaction(options, async () => {
            called = true
          }),
        ).rejects.toThrow("does not support")
        expect(called).toBe(false)
        expect(events).toEqual([])
      }
      await expect(
        orchid.$withOptions({ role: "some_role" }, async () => orchid.item.count()),
      ).rejects.toThrow("role")
      expect(await orchid.item.count()).toBe(0)
    }))

  test("rejects transaction control in SQL text before it ends the transaction", () =>
    withTable(async () => {
      const { database, orchid } = interop
      const failure = new Error("rollback after COMMIT")
      await expect(
        database.transaction(async () => {
          await orchid.$query`INSERT INTO kern_orchid_item VALUES (1, 'uncommitted')`
          await expect(Promise.resolve(orchid.$query`COMMIT`)).rejects.toThrow(
            "transaction control",
          )
          await expect(Promise.resolve(orchid.$queryArrays`/* raw */ SAVEPOINT x`)).rejects.toThrow(
            "transaction control",
          )
          await expect(Promise.resolve(orchid.$query`; COMMIT`)).rejects.toThrow(
            "transaction control",
          )
          throw failure
        }),
      ).rejects.toBe(failure)
      expect(await orchid.item.count()).toBe(0)
    }))
})
