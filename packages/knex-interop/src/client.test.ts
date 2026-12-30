import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import {
  connectToDatabase,
  describePooledPostgres,
  describePostgres,
} from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import type { Database, Driver } from "kern-db"
import type { StatementEvent } from "kern-db"
import { ConnectionError, createDatabase, QueryError } from "kern-db"
import { nodePostgresDriver } from "kern-db/node-postgres"
import { postgresJsDriver } from "kern-db/postgres-js"
import { openTestFixture, waitForLockedStatement } from "kern-db/testing"
import type { Knex } from "knex"
import type { QueryContext } from "objection"
import pg from "pg"
import postgres from "postgres"

import { describeVersions } from "./testing"

const { DATABASE_URL } = process.env

/** Drivers of kern-db over a connection to the test database, Bun SQL only under Bun. */
const drivers: [string, () => Promise<Driver>][] = [
  ["postgres.js", async () => postgresJsDriver(postgres(DATABASE_URL!, { max: 1 }))],
  [
    "node-postgres",
    async () => nodePostgresDriver(new pg.Pool({ connectionString: DATABASE_URL, max: 1 })),
  ],
]
if (process.versions.bun) {
  drivers.push([
    "Bun SQL",
    async () => {
      const { bunSqlDriver } = await import("kern-db/bun-sql")
      return bunSqlDriver(new Bun.SQL(DATABASE_URL!, { max: 1, prepare: false }))
    },
  ])
}

describeVersions("client", ({ Knex, createKnex, objection }) => {
  describe.skipIf(!DATABASE_URL).each(drivers)("over %s", (_, createDriver) => {
    let database: Database
    let knex: Knex
    /** Knex of the same version on its own pool of `pg`, to compare with. */
    let native: Knex
    beforeAll(async () => {
      database = createDatabase({ driver: await createDriver() })
      knex = createKnex(database)
      native = Knex({ client: "pg", connection: DATABASE_URL, pool: { min: 0, max: 1 } })
    })
    afterAll(async () => {
      await database.close()
      await native.destroy()
    })

    /** Runs `run` on the native Knex and on that of Kern and expects equal results. */
    async function expectSame(run: (knex: Knex) => PromiseLike<unknown>) {
      const expected = await run(native)
      expect(await run(knex)).toEqual(expected)
    }
    /** Fields of a raw result that Knex and Objection read. */
    const toResult = ({ command, rowCount, rows, fields }: pg.QueryResult) => ({
      command,
      rowCount,
      rows,
      fields: fields.map(({ name, dataTypeID }) => ({ name, dataTypeID })),
    })

    test("returns the values of pg", () =>
      expectSame(async knex =>
        toResult(
          await knex.raw(`SELECT 1::int4 AS int4, 9007199254740993::int8 AS int8, 1.50::numeric AS numeric,
            0.1::float8 AS float8, 'NaN'::float4 AS nan, true AS bool, 'text'::text AS text, NULL::int4 AS missing,
            '2024-02-03'::date AS date, '2024-02-03 04:05:06.789'::timestamp AS timestamp,
            '2024-02-03 04:05:06.789+03'::timestamptz AS timestamptz, '1 day 02:03:04'::interval AS interval,
            '{"a": [1, null]}'::json AS json, 'null'::jsonb AS jsonb, '\\x00ff'::bytea AS bytea,
            '{1,NULL,3}'::int4[] AS ints, '{"a,b","c\\"d"}'::text[] AS texts, '(1,2)'::point AS point,
            '7d444840-9dc0-11d1-b245-5ffdce74fad2'::uuid AS uuid`),
        ),
      ))

    test("sends the bindings of pg", () =>
      expectSame(async knex =>
        toResult(
          await knex.raw(
            "SELECT ?::int4 AS int, ?::int8 AS bigint, ?::bool AS bool, ?::text AS text, ?::text AS empty, ?::text AS missing, ?::timestamptz AS timestamptz, ?::jsonb AS object, ?::int4[] AS ints, ?::text[] AS texts, ?::bytea AS buffer, ?::bytea AS bytes, ?::bytea[] AS buffers, ?::int4 AS custom, ?::bytea AS custom_buffer, ?::jsonb IS NULL AS omitted",
            [
              1,
              9007199254740993n,
              false,
              'quote " and \\ backslash',
              "",
              null,
              new Date("2024-02-03T04:05:06.789Z"),
              { a: [1, null, "b"] },
              [1, null, 3],
              ["a,b", 'c"d', "\\", ""],
              Buffer.from([0, 255, 92]),
              new Uint8Array([1, 2]),
              [Buffer.from("a"), null],
              { toPostgres: () => 7 },
              { toPostgres: () => Buffer.from([1]) },
              { toJSON: () => undefined },
            ] as unknown as Knex.RawBinding[],
          ),
        ),
      ))

    test("returns the command, counts, rows, names, and types of a result of pg", async () => {
      await expectSame(async knex => toResult(await knex.raw("SELECT 1 AS a, 2 AS b, 3 AS a")))
      await expectSame(async knex => toResult(await knex.raw(`SELECT 1 AS "__proto__", 2 AS b`)))
      await expectSame(async knex => toResult(await knex.raw("SELECT 1 AS a WHERE false")))
      await expectSame(async knex =>
        toResult(await knex.raw("CREATE TEMP TABLE kern_knex_shape (id int)")),
      )
      await expectSame(async knex => toResult(await knex.raw("DROP TABLE kern_knex_shape")))
      await expectSame(async knex => toResult(await knex.raw("DO $$ BEGIN END $$")))
      await expectSame(async knex => toResult(await knex.raw("-- only a comment")))
    })

    test("gives the errors that Objection recognizes, with the fields of pg", async () => {
      class Child extends objection.Model {
        static override tableName = "kern_knex_child"
      }
      type Query = (knex: Knex) => PromiseLike<unknown>
      const insert =
        (values: object): Query =>
        knex =>
          Child.query(knex).insert(values)
      const failures: [string, Query][] = [
        ["UniqueViolationError", insert({ id: 1, parent_id: 1 })],
        ["ForeignKeyViolationError", insert({ id: 2, parent_id: 5 })],
        ["NotNullViolationError", insert({ id: 2 })],
        ["CheckViolationError", insert({ id: 2, parent_id: 1, amount: -1 })],
        ["DataError", knex => Child.query(knex).where("id", "text")],
        ["DBError", knex => Child.query(knex).where("missing", 1)],
      ]
      const setup = `CREATE TEMP TABLE kern_knex_parent (id int PRIMARY KEY);
        CREATE TEMP TABLE kern_knex_child (id int PRIMARY KEY, parent_id int NOT NULL REFERENCES kern_knex_parent, amount int CHECK (amount > 0));
        INSERT INTO kern_knex_parent VALUES (1); INSERT INTO kern_knex_child VALUES (1, 1, 1);`
      const cleanup = "DROP TABLE kern_knex_child, kern_knex_parent"
      // Each instance has one connection, which keeps its temporary tables.
      await native.raw(setup)
      await database.script(setup)
      try {
        for (const [name, query] of failures) {
          const expected = await catchDbError(query(native))
          const actual = await catchDbError(query(knex))
          expect(actual.constructor.name).toBe(name)
          expect(actual).toBeInstanceOf(objection.DBError)
          expect(actual.nativeError).toBeInstanceOf(pg.DatabaseError)
          expect(actual.nativeError.cause).toBeInstanceOf(QueryError)
          expect(readFields(actual)).toEqual(readFields(expected))
        }
      } finally {
        await native.raw(cleanup)
        await database.script(cleanup)
      }
    })

    /** Error of Objection with the fields of its classes. */
    interface DbError extends Error {
      nativeError: pg.DatabaseError
      table?: string
      columns?: string[]
      column?: string
      constraint?: string
    }

    /** Returns the error of Objection that a query rejects with. */
    async function catchDbError(query: PromiseLike<unknown>): Promise<DbError> {
      try {
        await query
      } catch (error) {
        return error as DbError
      }
      throw new Error("The query succeeded")
    }

    /** Returns the fields of an error of Objection and of its native error, apart from the length of the message, the number of the temporary schema, and the cause, which `pg` does not give. */
    function readFields({ nativeError, table, columns, column, constraint }: DbError) {
      const { length: _length, schema, cause: _cause, ...fields } = { ...nativeError }
      return {
        table,
        columns,
        column,
        constraint,
        message: nativeError.message,
        fields: { ...fields, schema: schema?.replace(/\d+$/, "") },
      }
    }
  })

  describePooledPostgres("in PostgreSQL", ({ database }) => {
    test("parses values with the parsers of types, also set later", async () => {
      const types = new pg.TypeOverrides()
      const knex = createKnex(database, { types })
      types.setTypeParser(pg.types.builtins.INT8, Number)
      types.setTypeParser(pg.types.builtins.TIMESTAMP, () => {
        throw new Error("timestamp is not allowed")
      })
      expect((await knex.raw("SELECT 5::int8 AS count, NULL::int8 AS missing")).rows).toEqual([
        { count: 5, missing: null },
      ])
      await expect(Promise.resolve(knex.raw("SELECT now()::timestamp"))).rejects.toThrow(
        "timestamp is not allowed",
      )
    })

    test("applies the options of Knex, such as those of the mappers of Objection", async () => {
      const knex = createKnex(database, { knex: objection.knexSnakeCaseMappers() })
      await knex.transaction(async trx => {
        await trx.schema.createTable("kernKnexMapped", table => {
          table.integer("itemId")
        })
        expect(await trx("kernKnexMapped").insert({ itemId: 1 }).returning("*")).toEqual([
          { itemId: 1 },
        ])
        const { rows } = await database.execute({
          text: "SELECT item_id FROM kern_knex_mapped",
          parameters: [],
        })
        expect(rows).toEqual([["1"]])
        await trx.rollback()
      })
    })

    test("rejects several statements in one raw query", async () => {
      const knex = createKnex(database)
      await expect(Promise.resolve(knex.raw("SELECT 1; SELECT 2"))).rejects.toMatchObject({
        code: "42601",
      })
    })

    test("keeps a connection error an error of Kern through Objection", async () => {
      const failed = createDatabase({
        driver: postgresJsDriver(postgres("postgres://127.0.0.1:1/none", { max: 1 })),
      })
      const knex = createKnex(failed)
      class Item extends objection.Model {
        static override tableName = "item"
      }
      try {
        await expect(Promise.resolve(Item.query(knex))).rejects.toBeInstanceOf(ConnectionError)
        await expect(
          Promise.resolve(knex.transaction(async trx => Item.query(trx))),
        ).rejects.toMatchObject({ name: "TransactionConnectionError", phase: "begin" })
      } finally {
        await failed.close()
      }
    })
  })

  describePostgres("graphs of Objection", ({ database, testTransaction }) => {
    const knex = createKnex(database)
    class Parent extends objection.Model {
      static override tableName = "kern_knex_parent"
      declare id: number
      declare name: string
      declare children?: Child[]
      static override get relationMappings() {
        return {
          children: {
            relation: objection.Model.HasManyRelation,
            modelClass: Child,
            join: { from: "kern_knex_parent.id", to: "kern_knex_child.parent_id" },
          },
        }
      }
    }
    class Child extends objection.Model {
      static override tableName = "kern_knex_child"
      declare id: number
      declare name: string
    }
    Parent.knex(knex)
    Child.knex(knex)

    test.each([
      ["with trx", true],
      ["without trx", false],
    ])("inserts, fetches, joins, and upserts a graph in a transaction %s", (_, explicit) =>
      testTransaction(async () => {
        await knex.schema
          .createTable("kern_knex_parent", table => {
            table.increments("id")
            table.text("name")
          })
          .createTable("kern_knex_child", table => {
            table.increments("id")
            table.integer("parent_id").references("kern_knex_parent.id")
            table.text("name")
          })
        const graph = { name: "parent", children: [{ name: "a" }, { name: "b" }] }
        const failure = new Error("rollback")
        await expect(
          Promise.resolve(
            Parent.transaction(async transaction => {
              const trx = explicit ? transaction : undefined
              const { id, children } = await Parent.query(trx).insertGraph(graph)
              const fetched = await Parent.query(trx)
                .findById(id)
                .withGraphFetched("children(ordered)")
                .modifiers({ ordered: query => void query.orderBy("name") })
              expect(fetched).toMatchObject(graph)
              const joined = await Parent.query(trx)
                .withGraphJoined("children")
                .orderBy("children.name")
              expect(joined).toMatchObject([graph])
              await Parent.query(trx).upsertGraph({
                id,
                name: "changed",
                children: [{ id: children![1]!.id, name: "c" }, { name: "d" }],
              } as never)
              expect(
                (
                  await database.execute({
                    text: "SELECT p.name, c.name FROM kern_knex_parent p JOIN kern_knex_child c ON c.parent_id = p.id ORDER BY c.name",
                    parameters: [],
                  })
                ).rows,
              ).toEqual([
                ["changed", "c"],
                ["changed", "d"],
              ])
              throw failure
            }),
          ),
        ).rejects.toBe(failure)
        expect(await Parent.query().resultSize()).toBe(0)
      }),
    )
  })

  describePostgres("test helpers of Kern", context => {
    const { database, testTransaction, wrapTestWithCommits } = context
    const knex = createKnex(database)

    test("reject queries and transactions outside a test transaction", async () => {
      const message = "outside a test transaction"
      await expect(Promise.resolve(knex.raw("SELECT 1"))).rejects.toThrow(message)
      await expect(Promise.resolve(knex.transaction(async () => {}))).rejects.toThrow(message)
    })

    test("roll back a fixture, a test transaction, and the transactions of Knex in it", async () => {
      const count = async () => Number((await knex("kern_knex_test").count())[0]!.count)
      const fixture = await openTestFixture(database, async () => {
        await knex.schema.createTable("kern_knex_test", table => table.integer("id"))
        await knex("kern_knex_test").insert({ id: 1 })
      })
      try {
        await testTransaction(async () => {
          await knex.transaction(async trx => {
            await trx("kern_knex_test").insert({ id: 2 })
          })
          await Promise.all([
            knex.transaction(trx => trx("kern_knex_test").insert({ id: 3 })),
            knex("kern_knex_test").insert({ id: 4 }),
            database.query`INSERT INTO kern_knex_test VALUES (5)`,
          ])
          expect(await count()).toBe(5)
          await testTransaction(async () => {
            await knex("kern_knex_test").delete()
          })
          expect(await count()).toBe(5)
        })
        await testTransaction(async () => {
          expect(await count()).toBe(1)
        })
      } finally {
        await fixture.close()
      }
      await testTransaction(async () => {
        expect(await knex.schema.hasTable("kern_knex_test")).toBe(false)
      })
    })

    const testWithCommits = wrapTestWithCommits(test, {
      connect: connectToDatabase,
      prepare: async () => {
        await knex.schema.createTable("kern_knex_seat", table => table.integer("id").primary())
        await knex("kern_knex_seat").insert({ id: 1 })
      },
    })

    testWithCommits(
      "commit the transactions of Knex, which wait for the locks of each other",
      async () => {
        const locked = Promise.withResolvers<Knex.Transaction>()
        const release = Promise.withResolvers<void>()
        const transaction1 = Promise.resolve(
          knex.transaction(async trx => {
            await trx("kern_knex_seat").where({ id: 1 }).forUpdate()
            locked.resolve(trx)
            await release.promise
          }),
        )
        const trx = await Promise.race([locked.promise, transaction1.then(() => undefined)])
        const transaction2 = Promise.resolve(
          knex.transaction(async trx => {
            await trx("kern_knex_seat").where({ id: 1 }).forUpdate()
            return trx("kern_knex_seat").pluck("id").orderBy("id")
          }),
        )
        const results = Promise.all([transaction1, transaction2])
        await waitForLockedStatement(database, "for update")
        // A statement of `trx` outside its callback runs in its transaction, in the database of the test.
        await trx!("kern_knex_seat").insert({ id: 2 })
        expect(await knex("kern_knex_seat").pluck("id")).toEqual([1])
        release.resolve()

        expect(await results).toEqual([undefined, [1, 2]])
      },
    )
  })

  describe("without a server", () => {
    /** Knex over the recording driver. */
    function createRecorded() {
      const { driver, statements } = createRecordingDriver()
      const database = createDatabase({ driver })
      return { database, knex: createKnex(database), statements }
    }

    test("emits the events of Knex on knex, trx, and the builder", async () => {
      const { knex } = createRecorded()
      const events: unknown[] = []
      const record = (source: string) => (query: { sql: string; __knexTxId?: string }) =>
        events.push([source, query.sql, query.__knexTxId !== undefined])
      knex.on("query", record("knex query"))
      knex.on("query-response", (_response, query) => record("knex response")(query))
      await knex.raw("SELECT 1").on("query", record("builder query"))
      await knex.transaction(async trx => {
        trx.on("query", record("trx query"))
        await trx.raw("SELECT 2")
      })
      expect(events).toEqual([
        ["builder query", "SELECT 1", false],
        ["knex query", "SELECT 1", false],
        ["knex response", "SELECT 1", false],
        ["knex query", "SELECT 2", true],
        ["trx query", "SELECT 2", true],
        ["knex response", "SELECT 2", true],
      ])
    })

    test("onStatement of the database receives the queries of Knex and the commands of its transactions", async () => {
      const { driver } = createRecordingDriver()
      const events: StatementEvent[] = []
      const knex = createKnex(
        createDatabase({ driver, onStatement: event => void events.push(event) }),
      )

      await knex.transaction(async trx => {
        await trx.raw("SELECT ?::int", [1])
      })

      expect(events.map(({ kind, text, parameters }) => ({ kind, text, parameters }))).toEqual([
        { kind: "transaction", text: "BEGIN", parameters: [] },
        { kind: "query", text: "SELECT $1::int", parameters: ["1"] },
        { kind: "transaction", text: "COMMIT", parameters: [] },
      ])
    })

    test("gives the hooks of Objection the trx of the query", async () => {
      const { knex, statements } = createRecorded()
      const transactions: unknown[] = []
      class Item extends objection.Model {
        static override tableName = "item"
        override async $beforeInsert({ transaction }: QueryContext) {
          transactions.push(typeof (transaction as Knex.Transaction).commit)
          await transaction.raw("SELECT 1")
        }
      }
      Item.knex(knex)
      await Item.transaction(async trx => Item.query(trx).insert({}))
      await Item.query().insert({})
      expect(transactions).toEqual(["function", "undefined"])
      expect(statements.map(({ connection }) => connection)).toEqual([1, 1, 1, 1, "pool", "pool"])
    })

    test.each(["BEGIN", "COMMIT;", "/* comment */ ROLLBACK", "SAVEPOINT a", "RELEASE a"])(
      "rejects %j before sending it",
      async sql => {
        const { knex, statements } = createRecorded()
        await expect(Promise.resolve(knex.raw(sql))).rejects.toThrow(
          "does not support transaction control statements",
        )
        expect(statements).toEqual([])
      },
    )

    test("rejects features that need a connection of pg", async () => {
      const { knex, statements } = createRecorded()
      const unsupported = "The Kern Knex client does not support"
      const streamed = Promise.withResolvers<unknown>()
      knex.raw("SELECT 1").stream().on("error", streamed.resolve)
      expect(await streamed.promise).toEqual(new TypeError(`${unsupported} streaming`))
      await knex.transaction(async trx => {
        const failed = Promise.withResolvers<unknown>()
        trx.raw("SELECT 1").stream().on("error", failed.resolve)
        expect(await failed.promise).toEqual(new TypeError(`${unsupported} streaming`))
      })
      expect(() => knex.raw("SELECT 1").timeout(10, { cancel: true })).toThrow("not supported")
      await expect(
        Promise.resolve(knex.raw("SELECT 1").options({ rowMode: "array" })),
      ).rejects.toEqual(new TypeError(`SELECT 1 - ${unsupported} the rowMode option of a query`))
      const connection = await knex.client.acquireConnection()
      expect(getThrownError(() => connection.query("SELECT 1"))).toEqual(
        new TypeError(`${unsupported} queries of a connection of its client; use knex.raw`),
      )
      expect(() => knex.raw("SELECT 1").connection(connection)).toThrow(unsupported)
      expect(statements.map(({ text }) => text)).toEqual(["BEGIN", "COMMIT"])
    })

    test("rejects the options of Knex that configure its connections", () => {
      const { database } = createRecorded()
      expect(
        getThrownError(() => createKnex(database, { knex: { searchPath: "app" } as Knex.Config })),
      ).toEqual(
        new TypeError(
          "The Kern Knex client does not support the searchPath option of Knex; configure the driver of the database",
        ),
      )
    })

    test("destroying it leaves the database open", async () => {
      const { database, knex, statements } = createRecorded()
      await knex.destroy()
      await database.query`SELECT 1`
      expect(statements).toHaveLength(1)
    })
  })
})
