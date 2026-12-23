import { describe, expect, test } from "bun:test"

import { getRejection } from "@kern-orm/test-harness/errors"
import { connectToDatabase, describePostgres } from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import {
  bindSchema,
  createDatabase,
  declareTable,
  defineSchema,
  includeDeleted,
  NotFoundError,
  onlyDeleted,
  sql,
} from "kern-orm"
import type { Connection, Database, Driver, SqlStatement } from "kern-orm/db"
import { getBackendPid, waitForLock } from "kern-orm/testing"
import * as t from "kern-orm/types"

import { NeighborNotFoundError, reorder } from "./reorder"

const task = declareTable("task", {
  id: t.integer.primaryKey(),
  columnId: t.integer.columnName("column_id"),
  lane: t.integer.nullable(),
  position: t.integer,
})

const label = declareTable("labels", {
  id: t.bigint.primaryKey(),
  position: t.smallint,
})

const badge = declareTable("badge", {
  id: t.bytea.primaryKey(),
  position: t.integer,
})

const rank = declareTable("rank", {
  id: t.integer.primaryKey(),
  position: t.bigint,
})

const event = declareTable("event", {
  // Timestamps that differ only in microseconds can decode to the same `Date`.
  id: t.timestamptz.transform({ decode: value => new Date(value) }).primaryKey(),
  position: t.integer,
})

// Two keys of one column, which a declaration allows.
const alias = declareTable("alias", {
  id: t.integer.primaryKey(),
  position: t.integer.columnName("id"),
  rank: t.integer,
  category: t.integer,
  categoryAlias: t.integer.columnName("category").defaultOnUpdate(1),
  data: t.json,
  code: t.text.withOperators({
    eq: (self, value: string) => sql(t.boolean)`lower(${self}) = lower(${value})`,
  }),
})

const note = declareTable(
  "note",
  {
    id: t.integer.primaryKey(),
    position: t.integer,
    deletedAt: t.timestamptz.nullable(),
  },
  { softDelete: "deletedAt" },
)

const schema = defineSchema({ task, label, badge, rank, event, alias, note })

const createTables = `
  CREATE TABLE task (id integer PRIMARY KEY, column_id integer NOT NULL, lane integer, position integer NOT NULL);
  CREATE TABLE labels (id bigint PRIMARY KEY, position smallint NOT NULL);
  CREATE TABLE badge (id bytea PRIMARY KEY, position integer NOT NULL);
  CREATE TABLE rank (id integer PRIMARY KEY, position bigint NOT NULL);
  CREATE TABLE event (id timestamptz PRIMARY KEY, position integer NOT NULL);
  CREATE TABLE note (id integer PRIMARY KEY, position integer NOT NULL, "deletedAt" timestamptz);
`

/** Inserts tasks `ids` into column `columnId` in their order, with positions from 0. */
function insertTasks(db: ReturnType<typeof bindTasks>, columnId: number, ids: number[]) {
  return db.task.insertMany(ids.map((id, position) => ({ id, columnId, position })))
}

/** Returns the `Db` of the tables of the tests over `database`. */
function bindTasks(database: Database) {
  return bindSchema(schema, database)
}

/** Returns `driver` whose connections run `hook` with each statement and the connection before they execute it, such as to commit changes of other transactions between the statements of `reorder`. */
function hookDriver(
  driver: Driver,
  hook: (statement: SqlStatement, connection: Connection) => Promise<void>,
): Driver {
  return {
    ...driver,
    async acquire() {
      const connection = await driver.acquire()
      return {
        ...connection,
        async execute(statement) {
          await hook(statement, connection)
          return connection.execute(statement)
        },
      }
    },
  }
}

/** Returns the IDs of the tasks of column `columnId` in the order that `reorder` keeps. */
function readOrder(db: ReturnType<typeof bindTasks>, columnId: number) {
  return db.task.where({ columnId }).orderBy("position", "id").pluck("id")
}

describe("arguments", () => {
  const recording = createRecordingDriver()
  const db = bindTasks(createDatabase({ driver: recording.driver }))

  test.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects index %p before it queries",
    async index => {
      await expect(
        reorder(db.task.where({ columnId: 1 }), { id: 1, column: "position", index }),
      ).rejects.toEqual(
        new RangeError(`reorder takes an index that is a non-negative safe integer, not ${index}`),
      )
      expect(recording.statements).toEqual([])
    },
  )

  test("rejects an index of another type, such as from an untyped request, by its type", async () => {
    const index = JSON.parse('{ "toString": 1 }') as number
    await expect(
      reorder(db.task.where({ columnId: 1 }), { id: 1, column: "position", index }),
    ).rejects.toEqual(
      new RangeError("reorder takes an index that is a non-negative safe integer, not object"),
    )
    expect(recording.statements).toEqual([])
  })

  test.each([
    { name: "index and after", options: { index: 0, after: 2 } },
    { name: "after and before", options: { after: null, before: null } },
    { name: "no destination", options: {} },
  ])("rejects options of $name before it queries", async ({ options }) => {
    await expect(
      reorder(db.task.where({ columnId: 1 }), {
        id: 1,
        column: "position",
        ...(options as { index: number }),
      }),
    ).rejects.toEqual(new TypeError("reorder takes exactly one of index, after, and before"))
    expect(recording.statements).toEqual([])
  })

  test.each([
    { group: {}, message: "reorder takes a non-empty object of column values as group" },
    { group: { id: 2 }, message: 'reorder cannot group by "id", the primary key' },
    { group: { position: 2 }, message: 'reorder cannot group by "position", the sort column' },
    {
      group: { missing: 2 },
      message: 'reorder cannot group by "missing", which is not a column of table "task"',
    },
  ])("rejects an invalid group $group before it queries", async ({ group, message }) => {
    await expect(
      reorder(db.task.all(), { id: 1, column: "position", index: 0, group: group as any }),
    ).rejects.toEqual(new TypeError(message))
    expect(recording.statements).toEqual([])
  })

  test.each([
    { group: { position: 2 }, message: 'reorder cannot group by "position", the primary key' },
    {
      group: { category: 1, categoryAlias: 2 },
      message: 'reorder cannot group by "categoryAlias", which names the same column as "category"',
    },
    {
      group: { category: 2 },
      message:
        'reorder cannot group by "category", whose column has defaultOnUpdate under "categoryAlias"',
    },
    {
      group: { categoryAlias: 2 },
      message: 'reorder cannot group by "categoryAlias", whose column has defaultOnUpdate',
    },
    {
      group: { data: {} },
      message: 'reorder cannot group by "data", whose type has no eq operator',
    },
    {
      group: { code: "A" },
      message:
        'reorder cannot group by "code", whose eq differs from equalityOperators.eq in this copy of kern-orm',
    },
  ])("rejects an incompatible group $group before it queries", async ({ group, message }) => {
    await expect(
      reorder(db.alias.all(), { id: 1, column: "rank", index: 0, group: group as any }),
    ).rejects.toEqual(new TypeError(message))
    expect(recording.statements).toEqual([])
  })

  test.each([
    { name: "undefined", value: undefined },
    { name: "a SQL fragment", value: sql`1` },
    { name: "a query of SQL text", value: db.$query`SELECT 1` },
    { name: "a subquery", value: db.task.find(1).get("columnId") },
  ])("rejects $name in group before it queries", async ({ value }) => {
    await expect(
      reorder(db.task.all(), {
        id: 1,
        column: "position",
        index: 0,
        group: { columnId: value as unknown as number },
      }),
    ).rejects.toEqual(
      new TypeError('reorder requires a concrete value for group column "columnId"'),
    )
    expect(recording.statements).toEqual([])
  })

  test("takes an option of undefined as missing", async () => {
    await expect(
      reorder(db.task.where({ columnId: 1 }), {
        id: 1,
        column: "position",
        index: undefined as unknown as number,
        after: undefined,
      }),
    ).rejects.toEqual(new TypeError("reorder takes exactly one of index, after, and before"))
  })

  test.each([
    {
      name: "without a filter",
      query: db.task,
      message:
        "update requires a filter that restricts the rows, such as of where or find; call all() to update every row",
    },
    {
      name: "of a filter object that ends up empty",
      query: db.task.where({}),
      message:
        "update requires a filter that restricts the rows, such as of where or find; call all() to update every row",
    },
    {
      name: "with an order",
      query: db.task.where({ columnId: 1 }).orderBy("id"),
      message:
        "update cannot sort or limit the rows it changes; choose them with where, find, or findBy instead of take, limit, offset, orderBy, distinct, or distinctOn",
    },
  ])("rejects a query $name before it queries, as update does", async ({ query, message }) => {
    await expect(reorder(query, { id: 1, column: "position", index: 0 })).rejects.toEqual(
      new Error(message),
    )
    expect(recording.statements).toEqual([])
  })

  test("rejects a sort column whose physical column is that of the primary key before it queries", async () => {
    await expect(reorder(db.alias.all(), { id: 1, column: "position", index: 0 })).rejects.toEqual(
      new TypeError('reorder cannot sort records by "position", a column of the primary key'),
    )
    expect(recording.statements).toEqual([])
  })

  test("rejects a query that is not bound to a Db", async () => {
    await expect(
      reorder(schema.task.where({ columnId: 1 }) as unknown as typeof db.task, {
        id: 1,
        column: "position",
        index: 0,
      }),
    ).rejects.toEqual(
      new TypeError("reorder takes a query of a Db, such as db.task.where({ columnId })"),
    )
  })
})

test("locks the moved record and target group together in key order within the base filter", async () => {
  const recording = createRecordingDriver()
  const db = bindTasks(createDatabase({ driver: recording.driver }))
  await expect(
    reorder(db.task.where({ lane: 7 }), {
      id: 1,
      column: "position",
      index: 0,
      group: { columnId: 2 },
    }),
  ).rejects.toBeInstanceOf(NotFoundError)
  expect(recording.statements[1]).toMatchObject({
    text: 'SELECT "task"."id" AS "id" FROM "task" AS "task" WHERE "task"."lane" = $1 AND ("task"."id" = $2 OR "task"."column_id" = $3) ORDER BY 1 FOR UPDATE',
    parameters: ["7", "1", "2"],
  })
})

describePostgres("reorder", ({ database, testTransaction }) => {
  const db = bindTasks(database)

  /** Runs `callback` in a test transaction with the tables of the tests. */
  const runWithTables = (callback: () => Promise<void>) =>
    testTransaction(async () => {
      await database.script(createTables)
      await callback()
    })

  test.each([
    { name: "up", id: 4, index: 1, order: [1, 4, 2, 3, 5] },
    { name: "down", id: 2, index: 3, order: [1, 3, 4, 2, 5] },
    { name: "to the start", id: 4, index: 0, order: [4, 1, 2, 3, 5] },
    { name: "to the end", id: 2, index: 4, order: [1, 3, 4, 5, 2] },
    { name: "past the end", id: 2, index: 100, order: [1, 3, 4, 5, 2] },
    { name: "from the start to the end", id: 1, index: 4, order: [2, 3, 4, 5, 1] },
    { name: "from the end to the start", id: 5, index: 0, order: [5, 1, 2, 3, 4] },
  ])("moves a record $name", ({ id, index, order }) =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2, 3, 4, 5])
      await reorder(db.task.where({ columnId: 1 }), { id, column: "position", index })
      expect(await readOrder(db, 1)).toEqual([...order])
    }),
  )

  test.each([
    { name: "after a record above", id: 4, after: 1, order: [1, 4, 2, 3, 5] },
    { name: "after a record below", id: 2, after: 4, order: [1, 3, 4, 2, 5] },
    { name: "after the last record", id: 2, after: 5, order: [1, 3, 4, 5, 2] },
    { name: "to the start after null", id: 4, after: null, order: [4, 1, 2, 3, 5] },
  ])("moves a record $name", ({ id, after, order }) =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2, 3, 4, 5])
      await reorder(db.task.where({ columnId: 1 }), { id, column: "position", after })
      expect(await readOrder(db, 1)).toEqual([...order])
    }),
  )

  test.each([
    { name: "before a record above", id: 4, before: 2, order: [1, 4, 2, 3, 5] },
    { name: "before a record below", id: 2, before: 5, order: [1, 3, 4, 2, 5] },
    { name: "before the first record", id: 4, before: 1, order: [4, 1, 2, 3, 5] },
    { name: "to the end before null", id: 2, before: null, order: [1, 3, 4, 5, 2] },
  ])("moves a record $name", ({ id, before, order }) =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2, 3, 4, 5])
      await reorder(db.task.where({ columnId: 1 }), { id, column: "position", before })
      expect(await readOrder(db, 1)).toEqual([...order])
    }),
  )

  test("moves records again and again", () =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2, 3, 4])
      const shard = db.task.where({ columnId: 1 })
      await reorder(shard, { id: 1, column: "position", index: 2 })
      await reorder(shard, { id: 4, column: "position", index: 0 })
      await reorder(shard, { id: 3, column: "position", index: 3 })
      await reorder(shard, { id: 1, column: "position", index: 1 })
      expect(await readOrder(db, 1)).toEqual([4, 1, 2, 3])
    }))

  test("orders records of equal values by their primary key", () =>
    runWithTables(async () => {
      await db.task.insertMany([4, 2, 5, 1, 3].map(id => ({ id, columnId: 1, position: 0 })))
      const shard = db.task.where({ columnId: 1 })
      await reorder(shard, { id: 5, column: "position", index: 1 })
      expect(await readOrder(db, 1)).toEqual([1, 5, 2, 3, 4])
      await reorder(shard, { id: 1, column: "position", index: 3 })
      expect(await readOrder(db, 1)).toEqual([5, 2, 3, 1, 4])
    }))

  test("splits records of equal values at the index by their primary key, with greater values after them", () =>
    runWithTables(async () => {
      const base = 9_007_199_254_740_993n
      await db.rank.insertMany([
        { id: 1, position: base },
        { id: 2, position: base },
        { id: 3, position: base + 1n },
        { id: 4, position: base + 2n },
      ])
      await reorder(db.rank.all(), { id: 4, column: "position", index: 1 })
      expect(await db.rank.orderBy("position", "id").pluck("id")).toEqual([1, 4, 2, 3])
    }))

  test("splits records of equal values by a primary key without ordering operators of kern-orm", () =>
    runWithTables(async () => {
      const key1 = new Uint8Array([1])
      const key2 = new Uint8Array([2])
      const key3 = new Uint8Array([3])
      await db.badge.insertMany([key1, key2, key3].map(id => ({ id, position: 0 })))
      await reorder(db.badge.all(), { id: key3, column: "position", index: 1 })
      expect(await db.badge.orderBy("position", "id").pluck("id")).toEqual([key1, key3, key2])
    }))

  test("splits records of equal values by a primary key whose decoded values lose its precision", () =>
    runWithTables(async () => {
      await database.script(`
        INSERT INTO event VALUES
          ('2026-01-01 00:00:00.000001+00', 0),
          ('2026-01-01 00:00:00.000002+00', 0),
          ('2026-01-01 00:00:00.001+00', 0)
      `)
      await reorder(db.event.all(), {
        id: new Date("2026-01-01T00:00:00.001Z"),
        column: "position",
        index: 1,
      })
      expect(
        await db.event.orderBy("position", "id").select(event => ({
          micros: sql(t.text)`to_char(${event.id}, 'US')`,
        })),
      ).toEqual([{ micros: "000001" }, { micros: "001000" }, { micros: "000002" }])
    }))

  test("keeps the moved record out of the shift, whose value would exceed its type", () =>
    runWithTables(async () => {
      await db.label.insertMany([
        { id: 1n, position: 0 },
        { id: 2n, position: 32_767 },
      ])
      await reorder(db.label.all(), { id: 2n, column: "position", index: 0 })
      expect(await db.label.orderBy("position", "id").select("id", "position")).toEqual([
        { id: 2n, position: 1 },
        { id: 1n, position: 2 },
      ])
    }))

  test("changes only the records of the query", () =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2, 3])
      await insertTasks(db, 2, [4, 5, 6])
      const other = await db.task.where({ columnId: 2 }).orderBy("id").select("id", "position")
      await reorder(db.task.where({ columnId: 1 }), { id: 3, column: "position", index: 0 })
      expect(await readOrder(db, 1)).toEqual([3, 1, 2])
      expect(await db.task.where({ columnId: 2 }).orderBy("id").select("id", "position")).toEqual(
        other,
      )
    }))

  test("preserves the position of a record that leaves the query before the final update", () =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2, 3, 4])
      // Moves task 4 to another column once the shift ends, as a transaction may after task 4 joined the column past the lock.
      await database.script(`
        CREATE FUNCTION leave_column() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF pg_trigger_depth() = 1 THEN
            UPDATE task SET column_id = 2 WHERE id = 4;
          END IF;
          RETURN NULL;
        END
        $$;
        CREATE TRIGGER leave_column AFTER UPDATE ON task
          FOR EACH STATEMENT EXECUTE FUNCTION leave_column();
      `)
      await reorder(db.task.where({ columnId: 1 }), { id: 4, column: "position", index: 1 })
      expect(await db.task.find(4).select("columnId", "position")).toEqual({
        columnId: 2,
        position: 3,
      })
    }))

  test("orders every record of the table after all()", () =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2])
      await insertTasks(db, 2, [3])
      await reorder(db.task.all(), { id: 3, column: "position", index: 0 })
      expect(await db.task.orderBy("position", "id").pluck("id")).toEqual([3, 1, 2])
    }))

  describe("a table with soft delete", () => {
    /** Runs `callback` with notes 1 to 6 in their order, of which 2, 4, and 6 are deleted. */
    const runWithNotes = (callback: () => Promise<void>) =>
      runWithTables(async () => {
        await db.note.insertMany(
          [1, 2, 3, 4, 5, 6].map((id, position) => ({
            id,
            position,
            deletedAt: id % 2 === 0 ? "2020-01-01T00:00:00Z" : null,
          })),
        )
        await callback()
      })

    test("moves among the records that are not deleted, leaving the deleted ones unchanged", () =>
      runWithNotes(async () => {
        const deleted = await db.note.use(onlyDeleted).orderBy("id").select("id", "position")
        await reorder(db.note.all(), { id: 5, column: "position", index: 0 })
        expect(await db.note.orderBy("position", "id").pluck("id")).toEqual([5, 1, 3])
        expect(await db.note.use(onlyDeleted).orderBy("id").select("id", "position")).toEqual(
          deleted,
        )
        await expect(
          reorder(db.note.all(), { id: 2, column: "position", index: 0 }),
        ).rejects.toBeInstanceOf(NotFoundError)
      }))

    test("moves among the deleted records after onlyDeleted, leaving the others unchanged", () =>
      runWithNotes(async () => {
        const trash = db.note.use(onlyDeleted)
        const others = await db.note.orderBy("id").select("id", "position")
        await reorder(trash, { id: 6, column: "position", index: 0 })
        expect(await trash.orderBy("position", "id").pluck("id")).toEqual([6, 2, 4])
        await reorder(trash, { id: 6, column: "position", before: null })
        expect(await trash.orderBy("position", "id").pluck("id")).toEqual([2, 4, 6])
        expect(await db.note.orderBy("id").select("id", "position")).toEqual(others)
      }))

    test("moves among all the records after includeDeleted, keeping the deleted ones deleted", () =>
      runWithNotes(async () => {
        const notes = db.note.use(includeDeleted)
        await reorder(notes.all(), { id: 5, column: "position", after: 1 })
        expect(await notes.orderBy("position", "id").pluck("id")).toEqual([1, 5, 2, 3, 4, 6])
        expect(await db.note.orderBy("id").pluck("id")).toEqual([1, 3, 5])
      }))
  })

  test.each([
    { name: "where it is", id: 4, destination: { index: 3 } },
    { name: "at the end past the last index", id: 4, destination: { index: 10 } },
    { name: "after the record before it", id: 3, destination: { after: 2 } },
    { name: "before the record after it", id: 3, destination: { before: 4 } },
    { name: "at the end before null", id: 4, destination: { before: null } },
  ])("leaves the values unchanged for a record $name", ({ id, destination }) =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2, 3, 4])
      await reorder(db.task.where({ columnId: 1 }), {
        id,
        column: "position",
        ...destination,
      })
      expect(await db.task.orderBy("id").pluck("position")).toEqual([0, 1, 2, 3])
    }),
  )

  // objection-reorder shifted the records of the query also without the record of the ID: https://github.com/IlyaSemenov/objection-reorder/blob/v2.0.0/src/index.ts#L42-L74
  test("rejects with NotFoundError of a record outside the query, without changes", () =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2])
      await insertTasks(db, 2, [3])
      const rejection = reorder(db.task.where({ columnId: 1 }), {
        id: 3,
        column: "position",
        index: 0,
      })
      await expect(rejection).rejects.toBeInstanceOf(NotFoundError)
      expect(await db.task.orderBy("id").pluck("position")).toEqual([0, 1, 0])
    }))

  test.each(["after", "before"] as const)(
    "rejects with NeighborNotFoundError of a record of %s outside the query, without changes",
    option =>
      runWithTables(async () => {
        await insertTasks(db, 1, [1, 2])
        await insertTasks(db, 2, [3])
        const error = await getRejection(
          reorder(db.task.where({ columnId: 1 }), {
            id: 1,
            column: "position",
            ...(option === "after" ? { after: 3 } : { before: 3 }),
          }),
        )
        expect(error).toBeInstanceOf(NeighborNotFoundError)
        expect(error).toMatchObject({
          option,
          id: 3,
          message: `reorder could not find the record of ${option} in the target list`,
        })
        expect(await db.task.orderBy("id").pluck("position")).toEqual([0, 1, 0])
      }),
  )

  test("rejects with NotFoundError of the moved record before it checks the record of after", () =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1])
      await expect(
        reorder(db.task.where({ columnId: 1 }), { id: 2, column: "position", after: 3 }),
      ).rejects.toBeInstanceOf(NotFoundError)
    }))

  test.each(["after", "before"] as const)("rejects a move %s the record itself", option =>
    runWithTables(async () => {
      await insertTasks(db, 1, [1, 2])
      await expect(
        reorder(db.task.where({ columnId: 1 }), {
          id: 1,
          column: "position",
          ...(option === "after" ? { after: 1 } : { before: 1 }),
        }),
      ).rejects.toEqual(new RangeError(`reorder cannot move a record ${option} itself`))
      expect(await db.task.orderBy("id").pluck("position")).toEqual([0, 1])
    }),
  )

  test("finds the record of an ID that differs from the decoded value of its key", () =>
    runWithTables(async () => {
      await db.label.insertMany([
        { id: 1n, position: 0 },
        { id: 2n, position: 0 },
      ])
      await reorder(db.label.all(), { id: 2, column: "position", index: 0 })
      expect(await db.label.orderBy("position", "id").pluck("id")).toEqual([2n, 1n])
    }))

  test("finds the record of after whose ID differs from the decoded value of its key", () =>
    runWithTables(async () => {
      await db.label.insertMany([
        { id: 1n, position: 0 },
        { id: 2n, position: 1 },
        { id: 3n, position: 2 },
      ])
      await reorder(db.label.all(), { id: 3n, column: "position", after: 1 })
      expect(await db.label.orderBy("position", "id").pluck("id")).toEqual([1n, 3n, 2n])
    }))

  describe("group", () => {
    const group = { columnId: 2 }
    const move = { id: 1, column: "position", group } as const

    test.each([
      { destination: { after: null }, order: [1, 3, 4] },
      { destination: { after: 3 }, order: [3, 1, 4] },
      { destination: { before: 4 }, order: [3, 1, 4] },
      { destination: { index: 1 }, order: [3, 1, 4] },
      { destination: { index: 9 }, order: [3, 4, 1] },
      { destination: { before: null }, order: [3, 4, 1] },
    ])("moves to $destination in another group", ({ destination, order }) =>
      runWithTables(async () => {
        await insertTasks(db, 1, [1, 2])
        await insertTasks(db, 2, [3, 4])
        await database.script(
          "ALTER TABLE task ADD UNIQUE (column_id, position) DEFERRABLE INITIALLY DEFERRED",
        )
        await reorder(db.task.all(), { ...move, ...destination })
        await database.script("SET CONSTRAINTS ALL IMMEDIATE")
        expect(await readOrder(db, 2)).toEqual([...order])
        expect(await readOrder(db, 1)).toEqual([2])
        expect(await db.task.find(2).get("position")).toBe(1)
      }),
    )

    test("moves into an empty group and reorders within it", () =>
      runWithTables(async () => {
        await insertTasks(db, 1, [1, 2])
        await reorder(db.task.all(), { ...move, before: null })
        expect(await db.task.find(1).select("columnId", "position")).toEqual({
          columnId: 2,
          position: 0,
        })
        await reorder(db.task.all(), { ...move, id: 2, after: 1 })
        await reorder(db.task.all(), { ...move, index: 1 })
        expect(await readOrder(db, 2)).toEqual([2, 1])
      }))

    test("leaves positions unchanged at the current index in the same group", () =>
      runWithTables(async () => {
        await insertTasks(db, 2, [1, 2])
        await reorder(db.task.all(), { ...move, index: 0 })
        expect(await db.task.orderBy("id").pluck("position")).toEqual([0, 1])
      }))

    test("enters a group at the same index when the old group value is NULL", () =>
      runWithTables(async () => {
        await insertTasks(db, 2, [1, 2])
        await db.task.find(2).update({ lane: 7 })
        await reorder(db.task.all(), { ...move, group: { columnId: 2, lane: 7 }, index: 0 })
        expect(await db.task.where({ lane: 7 }).orderBy("position", "id").pluck("id")).toEqual([
          1, 2,
        ])
      }))

    test("matches all group columns, including NULL, within the base query", () =>
      runWithTables(async () => {
        await insertTasks(db, 1, [1])
        await insertTasks(db, 2, [2, 3, 4])
        await db.task.where(task => task.id.in([1, 3])).update({ lane: 7 })
        await reorder(
          db.task.where(task => task.id.ne(4)),
          {
            ...move,
            group: { columnId: 2, lane: null },
            before: 2,
          },
        )
        expect(
          await db.task.where({ columnId: 2, lane: null }).orderBy("position", "id").pluck("id"),
        ).toEqual([1, 2, 4])
        expect(await db.task.orderBy("id").pluck("position")).toEqual([1, 2, 1, 2])
      }))

    test("checks the moved record in the base query and the neighbor in the target group", () =>
      runWithTables(async () => {
        await insertTasks(db, 1, [1, 2])
        await insertTasks(db, 2, [3])
        await expect(
          reorder(db.task.where({ columnId: 2 }), { ...move, before: 3 }),
        ).rejects.toBeInstanceOf(NotFoundError)
        await expect(reorder(db.task.all(), { ...move, after: 2 })).rejects.toMatchObject(
          new NeighborNotFoundError("after", 2),
        )
        await expect(reorder(db.task.all(), { ...move, before: 1 })).rejects.toBeInstanceOf(
          RangeError,
        )
        expect(await readOrder(db, 1)).toEqual([1, 2])
        expect(await readOrder(db, 2)).toEqual([3])
      }))
  })

  test("works with a deferred unique constraint of the position", () =>
    runWithTables(async () => {
      await database.script(`
        ALTER TABLE task ADD UNIQUE (column_id, position) DEFERRABLE INITIALLY DEFERRED
      `)
      await insertTasks(db, 1, [1, 2, 3, 4])
      await reorder(db.task.where({ columnId: 1 }), { id: 4, column: "position", index: 1 })
      // A test transaction never commits, so the constraint is checked here instead.
      await database.script("SET CONSTRAINTS ALL IMMEDIATE")
      expect(await readOrder(db, 1)).toEqual([1, 4, 2, 3])
    }))
})

describePostgres(
  "reorder in concurrent transactions",
  ({ database, getCommitTestDriver, wrapTestWithCommits }) => {
    const db = bindTasks(database)
    const testWithCommits = wrapTestWithCommits(test, {
      connect: connectToDatabase,
      prepare: () => database.script(createTables),
    })

    testWithCommits.each([
      { name: "to an index", move: { id: 1, index: 3 }, order: [4, 2, 3, 1] },
      {
        name: "after the record moved to the start",
        move: { id: 2, after: 4 },
        order: [4, 2, 1, 3],
      },
    ])("waits for the first move before moving a record $name", async ({ move, order }) => {
      const release = Promise.withResolvers<void>()
      await insertTasks(db, 1, [1, 2, 3, 4])
      await insertTasks(db, 2, [5, 6])
      const shard = db.task.where({ columnId: 1 })
      const held = Promise.withResolvers<void>()
      const move1 = db.$transaction(async () => {
        await reorder(shard, { id: 4, column: "position", index: 0 })
        held.resolve()
        await release.promise
      })
      // It rejects the test if the transaction fails before it holds the locks.
      await Promise.race([held.promise, move1])
      const backend = Promise.withResolvers<number>()
      const move2 = db.$transaction(async () => {
        backend.resolve(await getBackendPid(database))
        await reorder(shard, { column: "position", ...move })
      })
      // It rejects the test if the transaction fails before it reads its backend.
      const pid = await Promise.race([backend.promise, move2.then(() => backend.promise)])
      // A move among the records of another column does not wait for the locks of the first move, and the timeout rejects it if it does.
      await db.$transaction(
        () => reorder(db.task.where({ columnId: 2 }), { id: 6, column: "position", index: 0 }),
        { lockTimeout: 2000 },
      )
      await waitForLock(database, pid)
      release.resolve()
      await Promise.all([move1, move2])
      expect(await readOrder(db, 1)).toEqual([...order])
      expect(await readOrder(db, 2)).toEqual([6, 5])
    })

    testWithCommits.each([
      {
        name: "the moved record",
        id: 4,
        joinedPosition: 3,
        update: 2,
        order: [1, 2, 3],
      },
      {
        name: "a shifted record",
        id: 3,
        joinedPosition: 1,
        update: 1,
        order: [3, 1, 2],
      },
    ])(
      "preserves the position of $name when it leaves the query during an update",
      async ({ id, joinedPosition, update, order }) => {
        const release = Promise.withResolvers<void>()
        const waiting = Promise.withResolvers<number>()
        let leaving: Promise<void> | undefined
        await insertTasks(db, 1, [1, 2, 3])
        await insertTasks(db, 2, [4])
        let locked = false
        let joined = false
        let updates = 0
        const hook = async (statement: SqlStatement, connection: Connection) => {
          // Task 4 joins the column after the lock, before `reorder` reads the order.
          if (locked && !joined) {
            joined = true
            await db.$transaction(
              () => db.task.find(4).update({ columnId: 1, position: joinedPosition }),
              { lockTimeout: 2000 },
            )
          }
          if (statement.text.startsWith("SELECT") && statement.text.includes("FOR UPDATE")) {
            locked = true
          }
          if (statement.text.startsWith("UPDATE") && ++updates === update) {
            const held = Promise.withResolvers<void>()
            // Another transaction moves task 4 back, and commits once the update waits for it.
            // The lock timeouts of the transactions end a wait for each other within the timeout of the test.
            leaving = db.$transaction(
              async () => {
                await db.task.find(4).update({ columnId: 2 })
                held.resolve()
                await release.promise
              },
              { lockTimeout: 2000 },
            )
            await Promise.race([held.promise, leaving])
            waiting.resolve(await getBackendPid(connection))
          }
        }
        // Only the move uses the hooked driver, so the hook sees none of the other transactions.
        const hookedDb = bindTasks(
          createDatabase({ driver: hookDriver(getCommitTestDriver(), hook) }),
        )
        const moving = hookedDb.$transaction(
          () => reorder(hookedDb.task.where({ columnId: 1 }), { id, column: "position", index: 0 }),
          { lockTimeout: 2000 },
        )
        // It rejects the test if the move ends before its update waits.
        const pid = await Promise.race([
          waiting.promise,
          moving.then(() => Promise.reject(new Error("reorder ended before its update waited"))),
        ])
        await waitForLock(database, pid)
        release.resolve()
        await Promise.all([moving, leaving])
        expect(await readOrder(db, 1)).toEqual([...order])
        expect(await db.task.find(4).select("columnId", "position")).toEqual({
          columnId: 2,
          position: joinedPosition,
        })
      },
    )
  },
)
