import { describe, expect, it } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { ConnectionError, createDatabase, isQueryError, QueryError } from "kern-db"
import { createTestHelpers } from "kern-db/testing"

import { bindSchema } from "../execution/db"
import { sql } from "../expression/sql"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

const post = declareTable("post", {
  id: t.uuid,
  title: t.text,
})
const schema = defineSchema({ post })

const failure = new QueryError("division by zero", { code: "22012" })

/** `Db` over a recording driver that fails the statements that divide by zero with `failure`, and returns a row of one value with the others. */
function connectRecorded() {
  const { driver, statements } = createRecordingDriver({
    respond(statement) {
      if (statement.text.includes("/ 0")) {
        throw failure
      }
      return { rows: [["post-id"]] }
    },
  })
  return { db: bindSchema(schema, createDatabase({ driver })), statements }
}

type RecordedDb = ReturnType<typeof connectRecorded>["db"]

/** Bound queries of each class, whose statements succeed. */
function createQueries(db: RecordedDb) {
  return {
    select: db.post.pluck("id"),
    transformed: db.post.pluck("id").transform(ids => ids.length),
    record: db.$select({
      id: sql(t.text)`'x'`,
    }),
    mutation: db.post.insert({ id: "post-id", title: "First" }).get("id"),
  }
}

/** Bound queries of each class whose statements fail with `failure`. */
function createFailingQueries(db: RecordedDb) {
  const failing = sql(t.integer)`1 / 0`
  const posts = db.post.where(() => sql`${failing} = 1`)
  return {
    select: posts.pluck("id"),
    transformed: posts.pluck("id").transform(ids => ids.length),
    record: db.$select({
      id: failing,
    }),
    mutation: posts.delete(),
  }
}

/** Returns the rejection that `catch` handles. */
const returnError = (error: unknown) => error

describe("catch of a bound query", () => {
  it("executes the query once and resolves to its result, as awaiting it does", async () => {
    const { db, statements } = connectRecorded()
    const { select, transformed, record, mutation } = createQueries(db)

    expect(await select.catch(returnError)).toEqual(["post-id"])
    expect(await transformed.catch(returnError)).toBe(1)
    expect(await record.catch(returnError)).toEqual({ id: "post-id" })
    expect(await mutation.catch(returnError)).toBe("post-id")

    expect(statements).toHaveLength(4)
  })

  it("resolves to the result of its callback with the error of a statement that fails, and rejects with the error without a callback", async () => {
    const { db, statements } = connectRecorded()
    const { select, transformed, record, mutation } = createFailingQueries(db)

    expect(await select.catch(returnError)).toBe(failure)
    expect(await transformed.catch(returnError)).toBe(failure)
    expect(await record.catch(returnError)).toBe(failure)
    expect(await mutation.catch(returnError)).toBe(failure)
    await expect(select.catch()).rejects.toBe(failure)

    expect(statements).toHaveLength(5)
  })
})

describe("recover", () => {
  it("executes the query of each class once and resolves to the result of its callback on an error that its check accepts", async () => {
    const { db, statements } = connectRecorded()
    for (const query of Object.values(createFailingQueries(db))) {
      const promise = query.recover(e => isQueryError(e, "division_by_zero"), returnError)
      expect(await promise).toBe(failure)
      expect(await promise).toBe(failure)
    }
    expect(statements.map(statement => statement.connection)).toEqual([
      "pool",
      "pool",
      "pool",
      "pool",
    ])
  })

  it("calls the check and the callback after the nested transaction ends, and rejects with their errors", async () => {
    const { db, statements } = connectRecorded()
    await db.$transaction(async () => {
      const { mutation } = createFailingQueries(db)
      const recovered = await mutation.recover(
        e => {
          expect(statements.at(-1)?.text).toStartWith("RELEASE SAVEPOINT")
          return e === failure
        },
        () => db.post.pluck("id"),
      )
      expect(recovered).toEqual(["post-id"])
      const callbackError = new Error("application callback failed")
      const reject = () => {
        throw callbackError
      }
      await expect(mutation.recover(reject, returnError)).rejects.toBe(callbackError)
      await expect(mutation.recover(() => true, reject)).rejects.toBe(callbackError)
    })
  })

  it("rejects another query of the transaction until its nested transaction ends", async () => {
    const { db, statements } = connectRecorded()
    await db.$transaction(async () => {
      const first = db.post.pluck("id").then()
      const protectedQuery = createFailingQueries(db).select.recover(
        () => true,
        () => null,
      )
      await expect(db.post.pluck("id").then()).rejects.toThrow("a nested transaction is running")
      expect(await first).toEqual(["post-id"])
      expect(await protectedQuery).toBeNull()
    })
    expect(statements.map(s => s.text.split(" ")[0])).toEqual([
      "BEGIN",
      "SELECT",
      "SAVEPOINT",
      "SELECT",
      "ROLLBACK",
      "RELEASE",
      "COMMIT",
    ])
  })

  it("rejects with a lost connection, a serialization failure, or a deadlock without calling the check", async () => {
    for (const error of [
      new ConnectionError("lost"),
      new QueryError("retry", { code: "40001" }),
      new QueryError("deadlock", { code: "40P01" }),
    ]) {
      const { driver } = createRecordingDriver({
        respond() {
          throw error
        },
      })
      const db = bindSchema(schema, createDatabase({ driver }))
      await expect(
        db.post.recover(
          () => {
            throw new Error("unexpected predicate")
          },
          () => null,
        ),
      ).rejects.toBe(error)
    }
  })

  it("rejects with an error of its savepoint without calling the check", async () => {
    for (const command of ["SAVEPOINT", "RELEASE", "ROLLBACK TO"]) {
      const { driver } = createRecordingDriver({
        respond(statement) {
          if (statement.text.startsWith(command)) throw failure
          if (command === "ROLLBACK TO" && statement.text.startsWith("SELECT"))
            throw new QueryError("statement", { code: "22012" })
          return {}
        },
      })
      const db = bindSchema(schema, createDatabase({ driver }))
      let checked = false
      const running = db.$transaction(() =>
        db.post.recover(
          () => {
            checked = true
            return true
          },
          () => null,
        ),
      )
      if (command === "ROLLBACK TO") {
        await expect(running).rejects.toBeInstanceOf(SuppressedError)
      } else {
        await expect(running).rejects.toBe(failure)
      }
      expect(checked).toBe(false)
    }
  })

  it("rejects with an error of its savepoint in a test transaction alone without calling the check", async () => {
    const { driver } = createRecordingDriver({
      respond(statement) {
        if (statement.text.startsWith("SAVEPOINT")) throw failure
        return {}
      },
    })
    const database = createDatabase({ driver, test: true })
    const db = bindSchema(schema, database)
    const { testTransaction } = createTestHelpers(database, { before() {}, after() {} })
    let checked = false

    await testTransaction(async () => {
      await expect(
        db.post.recover(
          () => {
            checked = true
            return true
          },
          () => null,
        ),
      ).rejects.toBe(failure)
    })

    expect(checked).toBe(false)
  })

  it("runs no statement for a query of none and of in with an empty list", async () => {
    const { db, statements } = connectRecorded()

    await db.$transaction(async () => {
      for (const noPosts of [db.post.none(), db.post.where(post => post.id.in([]))]) {
        expect(
          await noPosts.pluck("id").recover(
            () => true,
            () => null,
          ),
        ).toEqual([])
      }
    })

    expect(statements.map(statement => statement.text)).toEqual(["BEGIN", "COMMIT"])
  })

  it("resolves the database once for each call and rejects when resolving it throws", async () => {
    const database = createDatabase({ driver: createRecordingDriver().driver })
    let calls = 0
    const db = bindSchema(schema, () => {
      if (++calls > 1) throw failure
      return database
    })
    expect(
      await db.post.recover(
        () => true,
        () => null,
      ),
    ).toEqual([])
    await expect(
      db.post.recover(
        () => true,
        () => null,
      ),
    ).rejects.toBe(failure)
  })
})

describe("finally of a bound query", () => {
  it("executes the query once, calls its callback, and passes on the result of the query", async () => {
    const { db, statements } = connectRecorded()
    const { select, transformed, record, mutation } = createQueries(db)
    let settled = 0
    const count = () => {
      settled++
    }

    expect(await select.finally(count)).toEqual(["post-id"])
    expect(await transformed.finally(count)).toBe(1)
    expect(await record.finally(count)).toEqual({ id: "post-id" })
    expect(await mutation.finally(count)).toBe("post-id")

    expect(settled).toBe(4)
    expect(statements).toHaveLength(4)
  })

  it("rejects with the error of its callback, also of an async one, for a query that resolves", async () => {
    const { db } = connectRecorded()
    const { select } = createQueries(db)
    const cleanupFailure = new Error("Cleanup failed")

    await expect(
      select.finally(() => {
        throw cleanupFailure
      }),
    ).rejects.toBe(cleanupFailure)
    await expect(
      select.finally(async () => {
        throw cleanupFailure
      }),
    ).rejects.toBe(cleanupFailure)
  })

  it("calls its callback and rejects with the error of a statement that fails", async () => {
    const { db, statements } = connectRecorded()
    const { select, transformed, record, mutation } = createFailingQueries(db)
    let settled = 0
    const count = () => {
      settled++
    }

    await expect(select.finally(count)).rejects.toBe(failure)
    await expect(transformed.finally(count)).rejects.toBe(failure)
    await expect(record.finally(count)).rejects.toBe(failure)
    await expect(mutation.finally(count)).rejects.toBe(failure)

    expect(settled).toBe(4)
    expect(statements).toHaveLength(4)
  })
})

describe("catch and finally", () => {
  it("execute the query again with each call, as each await does", async () => {
    const { db, statements } = connectRecorded()
    const { select } = createQueries(db)

    await select.catch(returnError)
    await select.finally()
    await select

    expect(statements).toHaveLength(3)
  })

  it("run the query in the ambient transaction", async () => {
    const { db, statements } = connectRecorded()
    const { select } = createQueries(db)

    await db.$transaction(async () => {
      await select.catch(returnError)
      await select.finally()
    })

    expect(statements.map(statement => statement.connection)).toEqual([1, 1, 1, 1])
  })
})

describe("unbound query", () => {
  it("has no then, catch, recover, or finally for each class", () => {
    const posts = schema.post.where({ id: "post-id" })
    const unbound = [
      posts.pluck("id"),
      posts.pluck("id").transform(ids => ids.length),
      schema.$select({}),
      posts.delete(),
    ]

    for (const query of unbound) {
      expect(query.then).toBeUndefined()
      expect(query.catch).toBeUndefined()
      expect(query.recover).toBeUndefined()
      expect(query.finally).toBeUndefined()
    }
  })
})
