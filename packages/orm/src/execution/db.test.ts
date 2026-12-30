import { describe, expect, it } from "bun:test"
import { AsyncLocalStorage } from "node:async_hooks"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import type { Database, DriverResult } from "kern-db"
import {
  createDatabase,
  identifier as identifierFragment,
  NotFoundError,
  param as paramFragment,
  sql as sqlFragment,
} from "kern-db"
import { createTestHelpers } from "kern-db/testing"
import { text } from "kern-db/types"

import { createSubquery } from "../ast/testing"
import { or } from "../expression/predicates"
import { identifier, joinSql, param, sql, unsafeSql } from "../expression/sql"
import { lower } from "../lowering/testing"
import type { AnySelectQuery } from "../query/select"
import { from, SelectQuery } from "../query/select"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable, declareView } from "../table/table"
import * as t from "../types"

import { bindSchema } from "./db"

const post = declareTable("post", {
  id: t.uuid,
  title: t.text,
})
const comment = declareTable("comment", {
  id: t.uuid,
})
const schema = defineSchema({ post })

function connectRecorded() {
  const { driver, statements, scripts } = createRecordingDriver({
    respond: () => ({ rows: [["post-id"]] }),
  })
  const db = bindSchema(schema, createDatabase({ driver }), { schemaName: "app" })
  return { db, statements, scripts }
}

it("executes a table entry query when awaited", async () => {
  const { db, statements } = connectRecorded()

  const rows: { id: string }[] = await db.post.where({ title: "Draft" }).select("id")

  expect(rows).toEqual([{ id: "post-id" }])
  expect(statements).toEqual([
    {
      connection: "pool",
      text: 'SELECT "post"."id" AS "id" FROM "app"."post" AS "post" WHERE "post"."title" = $1',
      parameters: ["Draft"],
    },
  ])
})

it("decodes selected fields with the types of their expressions", async () => {
  const { driver } = createRecordingDriver({
    respond: () => ({ rows: [["post-id", "Draft", "t", "DRAFT", "5"]] }),
  })
  const db = bindSchema(schema, createDatabase({ driver }))
  const label = t.text.transform({ decode: value => `label: ${value}` })

  const rows = await db.post.select("id").select(columns => ({
    heading: columns.title,
    isDraft: columns.title.eq("Draft"),
    label: sql(label)`upper(${columns.title})`,
    length: sql(t.integer)`length(${columns.title})`,
  }))

  expect(rows).toEqual([
    { id: "post-id", heading: "Draft", isDraft: true, label: "label: DRAFT", length: 5 },
  ])
})

it("returns the values of a query made by pluck", async () => {
  const { db } = connectRecorded()

  expect(await db.post.pluck("id")).toEqual(["post-id"])
  expect(await db.$execute(schema.post.pluck("id"))).toEqual(["post-id"])
})

it("returns the row of a query of one row or its value", async () => {
  const { db } = connectRecorded()

  expect(await db.post.select("id").take()).toEqual({ id: "post-id" })
  expect(await db.post.get("id")).toBe("post-id")
  expect(await db.$execute(schema.post.get("id").optional())).toBe("post-id")
})

it("rejects a query of one row without a row unless optional", async () => {
  const { driver } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }))

  await expect(Promise.resolve(db.post.take())).rejects.toThrow(NotFoundError)
  await expect(db.$execute(schema.post.get("id"))).rejects.toThrow(NotFoundError)
  expect(await db.post.take().optional()).toBeUndefined()
  expect(await db.$execute(schema.post.get("id").optional())).toBeUndefined()
})

it("executes a query built by use on the Db of the query it is called on", async () => {
  const { db, statements } = connectRecorded()

  const rows = await db.post.use(posts => posts.select("id"))

  expect(rows).toEqual([{ id: "post-id" }])
  expect(statements).toMatchObject([
    { text: 'SELECT "post"."id" AS "id" FROM "app"."post" AS "post"' },
  ])
})

it("executes a query of $select of its schema in its PostgreSQL schema", async () => {
  const { driver, statements } = createRecordingDriver({
    respond: () => ({ rows: [['["post-id"]']] }),
  })
  const db = bindSchema(schema, createDatabase({ driver }), { schemaName: "app" })
  const query = schema.$select({
    post: schema.post.select("id").take(),
  })

  expect(await db.$execute(query)).toEqual({ post: { id: "post-id" } })
  expect(statements[0]!.text).toContain('FROM "app"."post"')
})

describe("none", () => {
  it("resolves a query of rows in its rows mode without a statement, converting the result", async () => {
    const { db, statements } = connectRecorded()

    expect(await db.post.none().select("id")).toEqual([])
    expect(await db.post.select("id").take().optional().none()).toBeUndefined()
    expect(await db.post.select("id").take().nullable().none()).toBeNull()
    expect(
      await db.post
        .pluck("id")
        .none()
        .transform(ids => ids.length),
    ).toBe(0)
    expect(await db.$execute(schema.post.none().pluck("id"))).toEqual([])
    await expect(Promise.resolve(db.post.none().take())).rejects.toThrow(NotFoundError)
    expect(statements).toEqual([])
  })

  it("resolves an update and a delete of its rows without a statement", async () => {
    const { db, statements } = connectRecorded()

    expect(await db.post.none().update({ title: "Draft" })).toBe(0)
    expect(await db.post.none().delete().select("id")).toEqual([])
    expect(statements).toEqual([])
  })

  it("runs the statement of an aggregate, of exists, and of $select, which return one row", async () => {
    const rows = [["0"], ["f"], ["[]"]]
    const { driver, statements } = createRecordingDriver({
      respond: () => ({ rows: [rows.shift()!] }),
    })
    const db = bindSchema(schema, createDatabase({ driver }))

    expect(await db.post.none().count()).toBe(0)
    expect(await db.post.none().exists()).toBe(false)
    expect(
      await db.$select({
        ids: db.post.none().pluck("id"),
      }),
    ).toEqual({ ids: [] })

    expect(statements.map(({ text }) => text)).toEqual([
      'SELECT count(*) AS "count" FROM "post" AS "post" WHERE FALSE',
      'SELECT EXISTS (SELECT FROM "post" AS "post" WHERE FALSE) AS "exists"',
      expect.stringContaining("WHERE FALSE"),
    ])
  })

  it("compiles and rejects a query as it would run it", async () => {
    const { db, statements } = connectRecorded()

    expect(db.$compile(db.post.none().select("id"))).toEqual({
      text: 'SELECT "post"."id" AS "id" FROM "app"."post" AS "post" WHERE FALSE',
      parameters: [],
    })
    await expect(db.$execute(db.post.none().forUpdate())).rejects.toThrow(
      "Cannot lock the rows of a query outside a transaction",
    )
    expect(statements).toEqual([])
  })
})

describe("insertMany without records", () => {
  it("resolves to the number or the fields of no rows without a statement, converting the result", async () => {
    const { db, statements } = connectRecorded()
    const inserted = db.post.insertMany([])

    expect(await inserted).toBe(0)
    expect(await inserted.select("id")).toEqual([])
    expect(await inserted.onConflict().doNothing().pluck("id")).toEqual([])
    expect(await inserted.pluck("id").transform(ids => ids.length)).toBe(0)
    expect(statements).toEqual([])
  })
})

describe("a filter of in with an empty list", () => {
  it("resolves a query of rows, an update, and a delete without a statement", async () => {
    const { db, statements } = connectRecorded()
    const noPosts = db.post.where(post => post.id.in([]))

    expect(await noPosts.select("id")).toEqual([])
    expect(await noPosts.take().optional()).toBeUndefined()
    expect(await noPosts.update({})).toBe(0)
    expect(await noPosts.update({ title: "Draft" })).toBe(0)
    expect(await noPosts.delete().select("id")).toEqual([])
    expect(statements).toEqual([])
  })

  it("resolves a delete of a table with soft delete, which is an update, without a statement", async () => {
    const { driver, statements } = createRecordingDriver()
    const note = declareTable(
      "note",
      {
        id: t.integer,
        deletedAt: t.timestamptz.nullable(),
      },
      { softDelete: "deletedAt" },
    )
    const db = bindSchema(defineSchema({ note }), createDatabase({ driver }))

    expect(await db.note.where(note => note.id.in([])).delete()).toBe(0)
    expect(statements).toEqual([])
  })

  it("runs the statement of an aggregate and of exists, and of another branch of or", async () => {
    const responses = [{ rows: [["0"]] }, { rows: [["f"]] }, { count: 1 }]
    const { driver, statements } = createRecordingDriver({ respond: () => responses.shift()! })
    const db = bindSchema(schema, createDatabase({ driver }))
    const noPosts = db.post.where(post => post.id.in([]))

    expect(await noPosts.count()).toBe(0)
    expect(await noPosts.exists()).toBe(false)
    expect(await db.post.where(post => or(post.id.in([]), { title: "Draft" })).delete()).toBe(1)

    expect(statements.map(({ text }) => text)).toEqual([
      'SELECT count(*) AS "count" FROM "post" AS "post" WHERE FALSE',
      'SELECT EXISTS (SELECT FROM "post" AS "post" WHERE FALSE) AS "exists"',
      'DELETE FROM "post" AS "post" WHERE "post"."title" = $1',
    ])
  })
})

describe("$query", () => {
  /** Db of the schema in the PostgreSQL schema of `tenant.name`, read when a query compiles, over a recording driver that answers every statement with `result`. */
  function connectTenant(result: Partial<DriverResult> = {}) {
    const tenant = { name: "app" }
    const { driver, statements } = createRecordingDriver({ respond: () => result })
    const database = createDatabase({ driver })
    const db = bindSchema(schema, database, { schemaName: () => tenant.name })
    return { database, db, statements, tenant }
  }

  it("executes a statement when awaited, naming the tables of the Db in the PostgreSQL schema that it resolves at each compilation", async () => {
    const { db, statements, tenant } = connectTenant({ count: 3 })
    const query = db.$query`UPDATE ${db.post} SET title = ${"Draft"} WHERE ${sql`id = ${"post-id"}`}`

    expect(await query).toBe(3)
    tenant.name = "tenant"
    expect(query.toSQL().text).toBe('UPDATE "tenant"."post" SET title = $1 WHERE id = $2')
    await query
    expect(statements).toEqual([
      {
        connection: "pool",
        text: 'UPDATE "app"."post" SET title = $1 WHERE id = $2',
        parameters: ["Draft", "post-id"],
      },
      {
        connection: "pool",
        text: 'UPDATE "tenant"."post" SET title = $1 WHERE id = $2',
        parameters: ["Draft", "post-id"],
      },
    ])
  })

  it("decodes the fields of the rows of its statement by the types of select", async () => {
    const { db } = connectTenant({
      columns: [
        { name: "title", type: 25 },
        { name: "id", type: 25 },
      ],
      rows: [["Draft", "post-id"]],
    })

    expect(
      await db.$query`SELECT * FROM ${db.post}`.select({
        id: t.uuid,
        title: t.text,
      }),
    ).toEqual([{ id: "post-id", title: "Draft" }])
  })

  it("interpolates a fragment of the database layer as SQL, numbering its parameters with those of the statement", () => {
    const { db } = connectTenant()
    const condition = sqlFragment`${identifierFragment("id")} = ANY(${paramFragment(text, "post-id")}, ${"other-id"})`

    expect(
      db.$query`DELETE FROM ${db.post} WHERE title = ${"Draft"} AND ${condition}`.toSQL(),
    ).toEqual({
      text: 'DELETE FROM "app"."post" WHERE title = $1 AND "id" = ANY(($2::text), $3)',
      parameters: ["Draft", "post-id", "other-id"],
    })
  })

  it("interpolates the rows of joinSql, binding a param that the rows repeat once", () => {
    const { db } = connectTenant()
    const title = param(t.text, "Draft")
    const ids = ["post-1", "post-2"]

    expect(
      db.$query`INSERT INTO ${db.post} (id, title) VALUES ${joinSql(ids.map(id => sql`(${id}, ${title})`))}`.toSQL(),
    ).toEqual({
      text: 'INSERT INTO "app"."post" (id, title) VALUES ($1, ($2::text)), ($3, ($2::text))',
      parameters: ["post-1", "Draft", "post-2"],
    })
  })

  it("binds each param of the database layer once at its places and a value at each place, as query of the Database does", () => {
    const { database, db } = connectTenant()
    const queue = paramFragment(text, "mail")
    const otherQueue = paramFragment(text, "mail")
    const queueWithFallback = sqlFragment`coalesce(${queue}, ${"other"})`
    const expected = {
      text: "SELECT ($1::text), $2, ($3::text), coalesce(($1::text), $4), ($3::text), $5",
      parameters: ["mail", "mail", "mail", "other", "mail"],
    }

    expect(
      db.$query`SELECT ${queue}, ${"mail"}, ${otherQueue}, ${queueWithFallback}, ${otherQueue}, ${"mail"}`.toSQL(),
    ).toEqual(expected)
    expect(
      database.query`SELECT ${queue}, ${"mail"}, ${otherQueue}, ${queueWithFallback}, ${otherQueue}, ${"mail"}`.toSQL(),
    ).toEqual(expected)
  })

  it("names a table by identifier as it is, keeping values as parameters", () => {
    const { db } = connectTenant()

    expect(
      db.$query`UPDATE ${identifier("tenant", "post")} SET title = ${"Draft"}`.toSQL(),
    ).toEqual({
      text: 'UPDATE "tenant"."post" SET title = $1',
      parameters: ["Draft"],
    })
  })

  it("rejects a table of another Db and a table outside the schema of its Db, when it compiles and when it executes", async () => {
    const { database, db, statements } = connectTenant()
    const query = bindSchema(schema, database).$query`SELECT FROM ${db.post}`

    expect(() => query.toSQL()).toThrow('Table "post" interpolated into SQL is bound to another Db')
    await expect(Promise.resolve(query)).rejects.toThrow(
      'Table "post" interpolated into SQL is bound to another Db',
    )
    expect(() => db.$query`SELECT FROM ${defineSchema({ comment }).comment}`.toSQL()).toThrow(
      'Table "comment" is not part of the schema',
    )
    expect(statements).toEqual([])
  })

  it("is not executed by $execute or compiled by $compile, and cannot be a field, a value of a column, an operand, or a condition", async () => {
    const { db, statements } = connectTenant()
    const query = db.$query`SELECT 1`.get(t.text)
    const message =
      "A query of SQL text executes when it is awaited and compiles with its toSQL, not with $execute or $compile"
    const operand =
      "An expression takes a query of one value of a table, such as of get, an aggregate, or exists, not a query of SQL text"

    await expect(db.$execute(query as never)).rejects.toThrow(message)
    expect(() => db.$compile(query as never)).toThrow(message)
    expect(() => db.$select({ one: query as never })).toThrow(
      'Selected field "one" is a query of SQL text, which cannot be nested',
    )
    expect(() => db.post.insert({ id: "post-id", title: query as never })).toThrow(operand)
    expect(() => db.post.where(post => post.title.eq(query as never))).toThrow(operand)
    expect(() => db.post.where(query as never)).toThrow(operand)
    expect(statements).toEqual([])
  })
})

describe("$queryOn", () => {
  /** Db of the schema in the PostgreSQL schema of `tenant.name` over a recording database, and a recording driver apart from it, which answers every statement with `result`. */
  function connectExecutor(result: Partial<DriverResult> = {}) {
    const tenant = { name: "app" }
    const { driver, statements } = createRecordingDriver()
    const database = createDatabase({ driver })
    const db = bindSchema(schema, database, { schemaName: () => tenant.name })
    const executor = createRecordingDriver({ respond: () => result })
    return {
      database,
      db,
      statements,
      tenant,
      executor: executor.driver,
      executed: executor.statements,
    }
  }

  it("executes a statement on the executor, outside the transaction of the database, naming the tables of the Db in the PostgreSQL schema that it resolves at each compilation", async () => {
    const { db, statements, tenant, executor, executed } = connectExecutor({ count: 2 })
    const query = db.$queryOn(executor)`UPDATE ${db.post} SET title = ${"Draft"}`

    const count = await db.$transaction(async () => {
      tenant.name = "tenant"
      return query
    })

    expect(count).toBe(2)
    expect(statements.map(({ text }) => text)).toEqual(["BEGIN", "COMMIT"])
    expect(executed).toEqual([
      {
        connection: "pool",
        text: 'UPDATE "tenant"."post" SET title = $1',
        parameters: ["Draft"],
      },
    ])
  })

  it("binds a param of the database layer and starts the statement with the comment of the query", async () => {
    const { db, executor, executed } = connectExecutor({
      columns: [{ name: "title", type: 25 }],
      rows: [["Draft"]],
    })

    const title = await db.$queryOn(
      executor,
    )`SELECT title FROM ${db.post} WHERE title = ${paramFragment(text, "Draft")}`
      .comment("posts:title")
      .get(t.text)

    expect(title).toBe("Draft")
    expect(executed).toEqual([
      {
        connection: "pool",
        text: '/* posts:title */ SELECT title FROM "app"."post" WHERE title = ($1::text)',
        parameters: ["Draft"],
      },
    ])
  })

  it("rejects a value without execute, and a table of another Db as $query does", async () => {
    const { database, db, executor, executed } = connectExecutor()
    const query = bindSchema(schema, database).$queryOn(executor)`SELECT FROM ${db.post}`

    expect(getThrownError(() => db.$queryOn(["SELECT 1"] as never))).toEqual(
      new TypeError(
        "$queryOn() takes an object with an execute method, such as a driver or a connection, and returns the template of a statement: db.$queryOn(executor)`SELECT 1`",
      ),
    )
    await expect(Promise.resolve(query)).rejects.toEqual(
      new Error('Table "post" interpolated into SQL is bound to another Db'),
    )
    expect(executed).toEqual([])
  })
})

it("executes a script of its text or of a template that names its tables, in the ambient transaction", async () => {
  const { driver, statements, scripts } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }), { schemaName: "app" })

  await db.$script("CREATE SCHEMA app; CREATE TABLE app.post (id uuid, title text)")
  await db.$transaction(() => db.$script`CREATE INDEX ON ${db.post} (id); ANALYZE ${schema.post}`)

  expect(scripts).toEqual([
    {
      connection: "pool",
      script: "CREATE SCHEMA app; CREATE TABLE app.post (id uuid, title text)",
    },
    { connection: 1, script: 'CREATE INDEX ON "app"."post" (id); ANALYZE "app"."post"' },
  ])
  expect(statements).toEqual([
    { connection: 1, text: "BEGIN", parameters: [] },
    { connection: 1, text: "COMMIT", parameters: [] },
  ])
})

it("executes a script of a template that interpolates a name from identifier, also of the database layer", async () => {
  const { db, scripts } = connectRecorded()

  await db.$script`ANALYZE ${identifier("comment")}; ANALYZE ${identifierFragment("app", "post")}`

  expect(scripts).toEqual([
    { connection: "pool", script: 'ANALYZE "comment"; ANALYZE "app"."post"' },
  ])
})

it("executes a script of a template that interpolates the text of unsafeSql", async () => {
  const { db, scripts } = connectRecorded()

  await db.$script`ALTER TABLE ${db.post} ALTER COLUMN title TYPE ${unsafeSql("varchar(200)")}`

  expect(scripts).toEqual([
    { connection: "pool", script: 'ALTER TABLE "app"."post" ALTER COLUMN title TYPE varchar(200)' },
  ])
})

it("executes a script of a template that interpolates joinSql of names and fragments without values", async () => {
  const { db, scripts } = connectRecorded()

  await db.$script`CREATE INDEX ON ${db.post} (${joinSql([identifier("title"), sql`lower(id::text)`])})`

  expect(scripts).toEqual([
    { connection: "pool", script: 'CREATE INDEX ON "app"."post" ("title", lower(id::text))' },
  ])
})

it("executes a script of a template that interpolates a query without values as a subquery", async () => {
  const { db, scripts } = connectRecorded()

  await db.$script`CREATE VIEW titled AS ${db.post.select("id", "title")}`

  expect(scripts).toEqual([
    {
      connection: "pool",
      script:
        'CREATE VIEW titled AS (SELECT "post"."id" AS "id", "post"."title" AS "title" FROM "app"."post" AS "post")',
    },
  ])
})

it("rejects values in the template of a script, also in a query and a sql fragment", async () => {
  const { db, scripts } = connectRecorded()
  const message =
    "A script has no parameters, so it takes no values, also in the queries and sql fragments that it interpolates"

  await expect(db.$script`SELECT ${1}`).rejects.toThrow(message)
  await expect(db.$script`SELECT ${db.post.where({ title: "x" }).pluck("id")}`).rejects.toThrow(
    message,
  )
  await expect(db.$script`SELECT ${sql`upper(${"x"})`}`).rejects.toThrow(message)
  await expect(db.$script`SELECT ${paramFragment(text, "x")}`).rejects.toThrow(message)
  await expect(db.$script`SELECT ${joinSql([sql`1`, 2])}`).rejects.toThrow(message)
  expect(scripts).toEqual([])
})

it("rejects a table of a Db and an expression in the templates of a script and a query of its database, which take the fragments of the database layer", async () => {
  const { driver, scripts, statements } = createRecordingDriver()
  const database = createDatabase({ driver })
  const db = bindSchema(schema, database)
  const message = "A parameter without a type takes a string"
  const scriptMessage = "A template of SQL text takes only SQL fragments of kern-db"

  // @ts-expect-error A table of a Db takes $script of the Db.
  await expect(database.script`ANALYZE ${db.post}`).rejects.toThrow(scriptMessage)
  // @ts-expect-error An expression is not a fragment of the database layer.
  await expect(database.script`ANALYZE ${identifier("post")}`).rejects.toThrow(scriptMessage)
  // @ts-expect-error A table of a Db takes $query of the Db.
  expect(() => database.query`SELECT FROM ${db.post}`).toThrow(message)
  // @ts-expect-error An expression is not a fragment of the database layer.
  expect(() => database.query`SELECT FROM ${identifier("post")}`).toThrow(message)
  expect(scripts).toEqual([])
  expect(statements).toEqual([])
})

it("runs a transaction of the database with the options of $transaction", async () => {
  const { db, statements } = connectRecorded()

  await db.$transaction(() => db.$script("SELECT 1"), {
    isolation: "repeatable read",
    readOnly: true,
    searchPath: ["tenant_1"],
  })

  expect(statements).toMatchObject([
    { text: "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" },
    { text: "SELECT set_config($1, $2, true)", parameters: ["search_path", '"tenant_1"'] },
    { text: "COMMIT" },
  ])
})

it("joins a transaction of the database with $ensureTransaction and reports it through $isInTransaction", async () => {
  const { db, statements } = connectRecorded()

  let inTransaction: boolean | undefined
  await db.$database.transaction(() =>
    db.$ensureTransaction(async () => {
      inTransaction = db.$isInTransaction()
      await db.$script("SELECT 1")
    }),
  )

  expect(db.$isInTransaction()).toBe(false)
  expect(inTransaction).toBe(true)
  expect(statements.map(({ text }) => text)).toEqual(["BEGIN", "COMMIT"])
})

it("runs a callback of $afterCommit after the transaction of the database commits", async () => {
  const { driver, statements } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }))

  await db.$transaction(async () => {
    db.$afterCommit(() => db.post.select("id"))
  })

  expect(statements.map(({ connection, text }) => `${connection}: ${text}`)).toEqual([
    "1: BEGIN",
    "1: COMMIT",
    'pool: SELECT "post"."id" AS "id" FROM "post" AS "post"',
  ])
  expect(() => db.$afterCommit(() => {})).toThrow("outside a transaction")
})

it("runs a session of the database with $session and tells a transaction block with $isInTransactionBlock", async () => {
  const { db, statements } = connectRecorded()

  const blocks: boolean[] = []
  const result = await db.$session(async () => {
    blocks.push(db.$isInTransactionBlock())
    await db.$script("SELECT 1")
    await db.$transaction(async () => {
      blocks.push(db.$isInTransactionBlock())
    })
    return "done"
  })

  expect(result).toBe("done")
  expect(blocks).toEqual([false, true])
  expect(db.$isInTransactionBlock()).toBe(false)
  expect(statements).toEqual([
    { connection: 1, text: "BEGIN", parameters: [] },
    { connection: 1, text: "COMMIT", parameters: [] },
  ])
})

it("takes advisory locks in a transaction of the database with $lock and $tryLock", async () => {
  const { driver, statements } = createRecordingDriver({ respond: () => ({ rows: [["t"]] }) })
  const db = bindSchema(schema, createDatabase({ driver }))

  await db.$transaction(async () => {
    await db.$lock("import")
    await db.$tryLock("export")
  })

  expect(statements).toMatchObject([
    { text: "BEGIN" },
    { text: "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", parameters: ["import"] },
    { text: "SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0))", parameters: ["export"] },
    { text: "COMMIT" },
  ])
})

it("polls for an advisory lock in a session of the database with $pollLock, passing its signal", async () => {
  const { driver, statements } = createRecordingDriver({ respond: () => ({ rows: [["t"]] }) })
  const db = bindSchema(schema, createDatabase({ driver }))
  const reason = new Error("timeout")

  await db.$session(async () => {
    await expect(db.$pollLock("import", { signal: AbortSignal.abort(reason) })).rejects.toBe(reason)
    await db.$pollLock("import")
  })

  expect(statements).toMatchObject([
    { text: "SELECT pg_try_advisory_lock(hashtextextended($1, 0))", parameters: ["import"] },
    { text: "SELECT pg_advisory_unlock(hashtextextended(key, 0)) FROM unnest($1::text[]) AS key" },
  ])
})

describe("row locks", () => {
  const message =
    "Cannot lock the rows of a query outside a transaction, where the locks would end with its statement; a test transaction alone does not count"

  it("runs a query with a row lock in a transaction", async () => {
    const { db, statements } = connectRecorded()

    await db.$transaction(async () => await db.post.select("id").forUpdate())

    expect(statements.map(({ text }) => text)).toEqual([
      "BEGIN",
      'SELECT "post"."id" AS "id" FROM "app"."post" AS "post" FOR UPDATE',
      "COMMIT",
    ])
  })

  it("rejects a statement of a query or of $select that locks rows at any depth outside a transaction, without a statement, unlike $compile", async () => {
    const { db, statements } = connectRecorded()
    const locked = db.post.select("id").forUpdate()

    await expect(db.$execute(locked)).rejects.toThrow(message)
    await expect(db.$execute(db.$schema.post.select("id").forUpdate())).rejects.toThrow(message)
    await expect(
      db.$execute(
        db.post.select(post => ({
          title: db.post.where({ id: post.id }).get("title").forShare(),
        })),
      ),
    ).rejects.toThrow(message)
    await expect(
      db.$execute(
        db.$select({
          id: db.post.take().get("id").forUpdate(),
        }),
      ),
    ).rejects.toThrow(message)

    expect(statements).toEqual([])
    expect(db.$compile(locked).text).toEndWith("FOR UPDATE")
  })

  it("rejects an update without values that locks rows outside a transaction, since it changes no row", async () => {
    const { db, statements } = connectRecorded()
    const lockedId = db.post.orderBy("id").take().get("id").forUpdate()
    const update = db.post.where(post => post.id.eq(lockedId)).update({})

    await expect(Promise.resolve(update)).rejects.toThrow(message)
    expect(statements).toEqual([])
    await db.$transaction(async () => await update)
    expect(statements.map(({ text }) => text)).toEqual([
      "BEGIN",
      'SELECT FROM "app"."post" AS "post" WHERE "post"."id" = (SELECT "post_2"."id" AS "id" FROM "app"."post" AS "post_2" ORDER BY 1 LIMIT 1 FOR UPDATE)',
      "COMMIT",
    ])
  })

  it("rejects it in a test transaction alone, which code under test does not rely on, so that the lock is held in production too", async () => {
    const { driver, statements } = createRecordingDriver({
      respond: () => ({ rows: [["post-id"]] }),
    })
    const database = createDatabase({ driver, test: true })
    const db = bindSchema(schema, database)
    const locked = db.post.select("id").forUpdate()
    const { testTransaction } = createTestHelpers(database, { before() {}, after() {} })

    await testTransaction(async () => {
      await expect(db.$execute(locked)).rejects.toThrow(message)
      await db.$ensureTransaction(async () => await locked)
    })

    expect(statements.map(({ text }) => text)).toMatchObject([
      "BEGIN",
      expect.stringMatching(/^SAVEPOINT/),
      'SELECT "post"."id" AS "id" FROM "post" AS "post" FOR UPDATE',
      expect.stringMatching(/^RELEASE SAVEPOINT/),
      "ROLLBACK",
    ])
  })

  it("runs a mutation and a statement of SQL text that hold a lock outside a transaction, since the statement itself may rely on it", async () => {
    const { db, statements } = connectRecorded()
    const lockedId = db.post.orderBy("id").take().get("id").forUpdate({ skipLocked: true })

    await db.post.where(post => post.id.eq(lockedId)).update({ title: "Taken" })
    await db.$query`WITH taken AS (${db.post.select("id").forUpdate()}) DELETE FROM ${db.post} USING taken`

    expect(statements).toHaveLength(2)
    expect(statements[0]!.text).toContain("FOR UPDATE SKIP LOCKED")
    expect(statements[1]!.text).toContain("FOR UPDATE")
  })
})

it("leaves unbound queries unexecuted when returned from async functions", async () => {
  const { db, statements } = connectRecorded()
  const buildQuery = async () => db.$schema.post.where({ title: "Draft" })

  expect(await buildQuery()).toBeInstanceOf(SelectQuery)
  expect(statements).toEqual([])
})

it("compiles a bound query as its Db executes it", () => {
  const { db } = connectRecorded()
  const query = db.post.where({ title: "Draft" }).select("id")

  const statement = {
    text: 'SELECT "post"."id" AS "id" FROM "app"."post" AS "post" WHERE "post"."title" = $1',
    parameters: ["Draft"],
  }

  expect(query.toSQL()).toEqual(statement)
  expect(db.$compile(query)).toEqual(statement)
})

it("resolves a schema name function on each compilation of a bound query", () => {
  let tenant = "tenant_1"
  const { driver } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }), { schemaName: () => tenant })
  const query = db.post.select("id")

  expect(query.toSQL().text).toContain('FROM "tenant_1"."post"')
  tenant = "tenant_2"
  expect(query.toSQL().text).toContain('FROM "tenant_2"."post"')
})

it("calls the defaults of an insert before the function of the schema name", async () => {
  const { driver } = createRecordingDriver()
  const failure = new Error("No default")
  const draft = declareTable("draft", {
    id: t.uuid.default(() => {
      throw failure
    }),
  })
  const db = bindSchema(defineSchema({ draft }), createDatabase({ driver }), {
    schemaName: () => {
      throw new Error("No tenant")
    },
  })
  const insert = db.draft.insert({})

  expect(() => db.$compile(insert)).toThrow(failure)
  await expect(db.$execute(insert)).rejects.toBe(failure)
  await expect(insert.recover(() => true, String)).rejects.toBe(failure)
})

describe("tables and views whose declarations name a PostgreSQL schema", () => {
  const user = declareTable("user", {
    id: t.integer.primaryKey(),
    name: t.text,
  })
  const invoice = declareTable(
    "invoice",
    {
      id: t.integer.primaryKey(),
      userId: t.integer,
      total: t.integer,
    },
    { schemaName: "billing" },
  )
  // The name of a table of the Db in another PostgreSQL schema.
  const customer = declareView(
    "user",
    {
      userId: t.integer,
    },
    { schemaName: "billing" },
  )
  const billed = defineSchema({ user, invoice, customer }).$relations({
    user: {
      invoices: many(invoice, { from: "id", to: "userId" }),
    },
  })
  const database = createDatabase({ driver: createRecordingDriver().driver })

  it("a query names each in its PostgreSQL schema, beside a table in that of the Db", () => {
    let tenant = "tenant_1"
    const db = bindSchema(billed, database, { schemaName: () => tenant })
    const query = db.user
      .where(row => row.id.in(db.customer.pluck("userId")))
      .select(row => ({
        total: row.invoices.sum("total"),
      }))
    tenant = "tenant_2"

    expect(query.toSQL().text).toBe(
      'SELECT (SELECT sum("invoice"."total") AS "sum" FROM "billing"."invoice" AS "invoice" WHERE "invoice"."userId" = "user"."id") AS "total" FROM "tenant_2"."user" AS "user" WHERE "user"."id" IN (SELECT "user_2"."userId" AS "userId" FROM "billing"."user" AS "user_2")',
    )
    expect(db.$query`SELECT FROM ${db.user}, ${db.invoice}`.toSQL().text).toBe(
      'SELECT FROM "tenant_2"."user", "billing"."invoice"',
    )
  })

  it("a mutation names its table in the PostgreSQL schema of the declaration", () => {
    const db = bindSchema(billed, database, { schemaName: "app" })

    expect(db.invoice.insert({ id: 1, userId: 2, total: 3 }).toSQL().text).toBe(
      'INSERT INTO "billing"."invoice" AS "invoice" ("id", "userId", "total") VALUES ($1, $2, $3)',
    )
    expect(db.invoice.find(1).delete().toSQL().text).toBe(
      'DELETE FROM "billing"."invoice" AS "invoice" WHERE "invoice"."id" = $1',
    )
  })

  it("a query names a table in the PostgreSQL schema of its declaration without one of the Db, and whatever that of toSQL", () => {
    const text = 'SELECT "invoice"."id" AS "id" FROM "billing"."invoice" AS "invoice"'

    expect(bindSchema(billed, database).invoice.select("id").toSQL().text).toBe(text)
    expect(billed.invoice.select("id").toSQL({ schemaName: "app" }).text).toBe(text)
  })
})

it("gives its PostgreSQL schema by $schemaName, calling a schema name function when read", () => {
  let tenant = "tenant_1"
  const database = createDatabase({ driver: createRecordingDriver().driver })
  const tenantDb = bindSchema(schema, database, { schemaName: () => tenant })

  expect(tenantDb.$schemaName).toBe("tenant_1")
  tenant = "tenant_2"
  expect(tenantDb.$schemaName).toBe("tenant_2")
  expect(bindSchema(schema, database, { schemaName: "app" }).$schemaName).toBe("app")
  expect(bindSchema(schema, database).$schemaName).toBeUndefined()
})

it("rejects a schema name longer than PostgreSQL keeps when it is bound or whenever its function returns one", async () => {
  // Names of two tenants that PostgreSQL would truncate to one schema.
  const prefix = "t".repeat(63)
  let tenant = "tenant_1"
  const { driver, statements } = createRecordingDriver()
  const database = createDatabase({ driver })
  const db = bindSchema(schema, database, { schemaName: () => tenant })
  const message = (name: string) =>
    `Cannot use "${name}" as the name of a PostgreSQL schema: it is longer than 63 bytes in UTF-8, so PostgreSQL would truncate it to "${prefix}"; use a shorter name`

  expect(getThrownError(() => bindSchema(schema, database, { schemaName: `${prefix}_1` }))).toEqual(
    new Error(message(`${prefix}_1`)),
  )
  expect(db.$schemaName).toBe("tenant_1")
  tenant = `${prefix}_2`
  expect(() => db.$schemaName).toThrow(message(tenant))
  expect(() => db.post.select("id").toSQL()).toThrow(message(tenant))
  expect(() => db.$query`SELECT id FROM ${db.post}`.toSQL()).toThrow(message(tenant))
  await expect(db.post.select("id").then()).rejects.toEqual(new Error(message(tenant)))
  expect(statements).toEqual([])
  tenant = prefix
  expect(db.$schemaName).toBe(prefix)
})

it("keeps the bind options it was bound with", () => {
  const { driver } = createRecordingDriver()
  const options = { schemaName: "app" }
  const db = bindSchema(schema, createDatabase({ driver }), options)
  options.schemaName = "other"

  expect(db.post.select("id").toSQL().text).toContain('FROM "app"."post"')
  expect(db.$schemaName).toBe("app")
})

it("gives the database it is bound to by $database", () => {
  const database = createDatabase({ driver: createRecordingDriver().driver })

  expect(bindSchema(schema, database).$database).toBe(database)
})

describe("function that returns the database", () => {
  const anotherDatabase =
    "The function passed to bindSchema returned another database inside the callback of a transaction or session of the Db; it must return the same database there"

  /** Creates a Db bound to a function that returns the database that the async context provides, or the default one outside such a context, and counts its calls. */
  function connectProvided() {
    const defaultDriver = createRecordingDriver({ respond: () => ({ rows: [["post-id"]] }) })
    const providedDriver = createRecordingDriver({ respond: () => ({ rows: [["post-id"]] }) })
    const defaultDatabase = createDatabase({ driver: defaultDriver.driver })
    const providedDatabase = createDatabase({ driver: providedDriver.driver })
    const context = new AsyncLocalStorage<Database>()
    let calls = 0
    const db = bindSchema(schema, () => {
      calls++
      return context.getStore() ?? defaultDatabase
    })
    /** Runs `callback` with the provided database in the async context. */
    const provide = <T>(callback: () => T) => context.run(providedDatabase, callback)
    return {
      db,
      provide,
      defaultDatabase,
      providedDatabase,
      defaultStatements: defaultDriver.statements,
      providedStatements: providedDriver.statements,
      providedScripts: providedDriver.scripts,
      countCalls: () => calls,
    }
  }

  it("calls it for each statement in the async context of the caller, not when a query is built", async () => {
    const { db, provide, defaultStatements, providedStatements, providedScripts, countCalls } =
      connectProvided()
    const query = db.post.select("id")
    const textQuery = db.$query`SELECT 1`
    const select = 'SELECT "post"."id" AS "id" FROM "post" AS "post"'

    expect(query.toSQL().text).toBe(select)
    expect(countCalls()).toBe(0)

    await provide(async () => {
      await query
      await textQuery
      await db.$execute(schema.post.select("id"))
      await db.$script("SELECT 2")
    })
    await query

    expect(countCalls()).toBe(5)
    expect(providedStatements.map(({ text }) => text)).toEqual([select, "SELECT 1", select])
    expect(providedScripts).toEqual([{ connection: "pool", script: "SELECT 2" }])
    expect(defaultStatements.map(({ text }) => text)).toEqual([select])
  })

  it("calls it at the start of a transaction, a session, and a lock, for $afterCommit, and when $database is read", async () => {
    const { db, provide, providedDatabase, defaultStatements, providedStatements } =
      connectProvided()
    const calls: string[] = []

    const inside = await provide(() =>
      db.$transaction(async () => {
        await db.$lock("import")
        await db.$ensureTransaction(async () => {})
        db.$afterCommit(() => {
          calls.push("after the commit")
        })
        return { inTransaction: db.$isInTransaction(), database: db.$database }
      }),
    )
    await provide(() => db.$session(async () => db.$isInTransactionBlock()))

    expect(inside).toEqual({ inTransaction: true, database: providedDatabase })
    expect(calls).toEqual(["after the commit"])
    expect(providedStatements.map(({ text }) => text)).toEqual([
      "BEGIN",
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      "COMMIT",
    ])
    expect(defaultStatements).toEqual([])
  })

  it("rejects another database inside a transaction or a session of the Db, and accepts it after", async () => {
    const { db, provide, providedStatements } = connectProvided()

    await db.$transaction(async () => {
      await expect(provide(async () => await db.post.select("id"))).rejects.toEqual(
        new Error(anotherDatabase),
      )
      await expect(provide(() => db.$transaction(async () => {}))).rejects.toEqual(
        new Error(anotherDatabase),
      )
      expect(getThrownError(() => provide(() => db.$isInTransaction()))).toEqual(
        new Error(anotherDatabase),
      )
      await db.$transaction(async () => await db.post.select("id"))
    })
    await db.$session(async () => {
      await expect(provide(() => db.$script("SELECT 1"))).rejects.toEqual(
        new Error(anotherDatabase),
      )
    })
    await provide(async () => await db.post.select("id"))

    expect(providedStatements.map(({ text }) => text)).toEqual([
      'SELECT "post"."id" AS "id" FROM "post" AS "post"',
    ])
  })

  it("rejects another database for a query that the callback of a transaction returns without awaiting it", async () => {
    const first = createDatabase({ driver: createRecordingDriver().driver })
    const { driver, statements } = createRecordingDriver()
    const second = createDatabase({ driver })
    let current = first
    const db = bindSchema(schema, () => current)
    const query = db.post.select("id")

    await expect(
      db.$transaction(() => {
        current = second
        return query
      }),
    ).rejects.toEqual(new Error(anotherDatabase))

    expect(statements).toEqual([])
  })

  it("rejects another database in $ensureTransaction that joins a transaction of the database, but not outside its callback", async () => {
    const { db, provide, defaultDatabase, providedStatements } = connectProvided()
    const select = 'SELECT "post"."id" AS "id" FROM "post" AS "post"'

    await defaultDatabase.transaction(async () => {
      await db.$ensureTransaction(async () => {
        await expect(provide(async () => await db.post.select("id"))).rejects.toEqual(
          new Error(anotherDatabase),
        )
      })
      await provide(async () => await db.post.select("id"))
    })

    expect(providedStatements.map(({ text }) => text)).toEqual([select])
  })

  it("rejects a value that is not a database, such as of a missing provider", async () => {
    const db = bindSchema(schema, () => undefined as unknown as Database)
    const error = new TypeError("The function passed to bindSchema must return a database")

    await expect(Promise.resolve(db.post.select("id"))).rejects.toEqual(error)
    await expect(db.$transaction(async () => {})).rejects.toEqual(error)
    await expect(db.$lock("import")).rejects.toEqual(error)
    expect(getThrownError(() => db.$isInTransaction())).toEqual(error)
    expect(getThrownError(() => db.$database)).toEqual(error)
  })

  it("runs its queries in a test transaction of the database that it returns", async () => {
    const { driver, statements } = createRecordingDriver()
    const database = createDatabase({ driver, test: true })
    const context = new AsyncLocalStorage<Database>()
    const db = bindSchema(schema, () => context.getStore()!)
    const { testTransaction } = createTestHelpers(database, { before() {}, after() {} })

    await context.run(database, () => testTransaction(async () => await db.post.select("id")))

    expect(statements.map(({ connection, text }) => [connection, text])).toEqual([
      [1, "BEGIN"],
      [1, expect.stringMatching(/^SAVEPOINT/)],
      [1, 'SELECT "post"."id" AS "id" FROM "post" AS "post"'],
      [1, expect.stringMatching(/^RELEASE SAVEPOINT/)],
      [1, "ROLLBACK"],
    ])
  })
})

it("runs its queries in the transactions of its database, together with statements of the database", async () => {
  const { driver, statements } = createRecordingDriver()
  const database = createDatabase({ driver })
  const db = bindSchema(schema, database, { schemaName: "app" })

  await database.transaction(async () => {
    await db.post.select("id")
    await database.query`SELECT 1`
  })

  expect(statements.map(({ connection }) => connection)).toEqual([1, 1, 1, 1])
  expect(statements.map(({ text }) => text)).toEqual([
    "BEGIN",
    'SELECT "post"."id" AS "id" FROM "app"."post" AS "post"',
    "SELECT 1",
    "COMMIT",
  ])
})

it("rejects compile options of a bound query", () => {
  const { db } = connectRecorded()
  const query: AnySelectQuery = db.post

  expect(() => query.toSQL({ schemaName: "other" })).toThrow(
    "A query bound to a Db compiles with the options of its Db",
  )
})

it("rejects a table outside its schema, also in a nested query", () => {
  const { db } = connectRecorded()
  const comments = from(comment).select(() => ({
    count: sql(t.bigint)`count(*)`,
  }))
  const query = db.post.select(() => ({
    commentCount: createSubquery(lower(comments), t.bigint),
  }))
  const error = 'Table "comment" is not part of the schema'

  // @ts-expect-error The schema has no table `comment`.
  expect(() => db.$compile(from(comment))).toThrow(error)
  expect(() => db.$compile(query)).toThrow(error)
})

it("rejects a relation outside its schema, also in a nested query, even of the same keys", () => {
  const commented = declareTable("commented", {
    id: t.uuid,
    postId: t.uuid,
  })
  const blog = defineSchema({ post, commented }).$relations({
    post: {
      comments: many(commented, { from: "id", to: "postId" }),
    },
  })
  const other = defineSchema({ post, commented }).$relations({
    post: {
      comments: many(commented, { from: "id", to: "postId" }),
    },
  })
  const db = bindSchema(blog, createDatabase({ driver: createRecordingDriver().driver }))
  const query = other.post.select(post => ({
    comments: post.comments,
  }))
  const nested = blog.post.select(post => ({
    nested: post.comments.select(() => ({
      comments: query,
    })),
  }))
  const error = 'Relation "post.comments" is not part of the schema'

  expect(() => db.$compile(query)).toThrow(error)
  expect(() => db.$compile(nested)).toThrow(error)
  expect(
    db.$compile(
      blog.post.select(post => ({
        comments: post.comments,
      })),
    ).text,
  ).toContain('FROM "commented" AS "commented" WHERE "commented"."postId" = "post"."id"')
})

it("compiles a nested query bound to it into the statement of its parent", () => {
  const { db } = connectRecorded()
  const query = db.post.select(post => ({
    sameTitle: db.post.where(other => other.title.eq(post.title)).pluck("id"),
  }))

  expect(db.$compile(query).text).toContain(
    'FROM "app"."post" AS "post_2" WHERE "post_2"."title" = "post"."title") AS "sameTitle" FROM "app"."post" AS "post"',
  )
})

it("rejects a query bound to another Db, also in a nested query", () => {
  const { db } = connectRecorded()
  const { db: otherDb } = connectRecorded()
  const nested = otherDb.post.select(() => ({
    ids: db.post.pluck("id"),
  }))

  expect(() => otherDb.$compile(db.post)).toThrow("Cannot run a query bound to another Db")
  expect(() => otherDb.$compile(nested)).toThrow('Selected field "ids" is bound to another Db')
})

it("rejects a query of $select bound to another Db, or of a table outside its schema", () => {
  const { db } = connectRecorded()
  const { db: otherDb } = connectRecorded()
  const comments = schema.$select({
    comments: from(comment),
  })

  expect(() => otherDb.$compile(db.$select({}))).toThrow("Cannot run a query bound to another Db")
  expect(() => db.$compile(comments)).toThrow('Table "comment" is not part of the schema')
})
