import { afterAll, describe, expect, it } from "bun:test"

import { describePooledPostgres } from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import postgres from "postgres"

import type { Database } from "../database"
import { createDatabase } from "../database"
import { postgresJsDriver } from "../drivers/postgres-js"
import { boolean } from "../type/builtins/boolean"
import { integer } from "../type/builtins/numeric"
import { text } from "../type/builtins/text"

import { waitForLockedStatement } from "./lock-wait"
import { createTemporaryDatabase } from "./temporary-database"

describe("statements of a temporary database", () => {
  it("copies template0 without a template, since template1 may hold objects of the server", async () => {
    const { driver, statements } = createRecordingDriver()
    const { name } = await createTemporaryDatabase(driver)

    expect(name).toMatch(/^kern_test_[\da-f]{32}$/)
    expect(statements.map(statement => statement.text)).toEqual([
      `CREATE DATABASE "${name}" TEMPLATE "template0"`,
    ])
  })

  it("quotes the name of the template", async () => {
    const { driver, statements } = createRecordingDriver()
    const { name } = await createTemporaryDatabase(driver, { template: 'My "app"' })

    expect(statements.map(statement => statement.text)).toEqual([
      `CREATE DATABASE "${name}" TEMPLATE "My ""app"""`,
    ])
  })

  it("sends nothing when the database is already dropped", async () => {
    const { driver, statements } = createRecordingDriver()
    {
      await using temporary = await createTemporaryDatabase(driver)
      await temporary.drop()
    }
    expect(statements.map(({ text }) => text.split(" ", 1)[0])).toEqual(["CREATE", "DROP"])
  })

  it("drops the database when called again after a failure", async () => {
    let failing = true
    const { driver, statements } = createRecordingDriver({
      respond({ text }) {
        if (failing && text.startsWith("DROP")) {
          throw new Error("used by a prepared transaction")
        }
        return {}
      },
    })
    const temporary = await createTemporaryDatabase(driver)

    await expect(temporary.drop()).rejects.toEqual(new Error("used by a prepared transaction"))
    failing = false
    await temporary.drop()

    expect(statements.map(({ text }) => text.split(" ", 1)[0])).toEqual(["CREATE", "DROP", "DROP"])
  })
})

describePooledPostgres("temporary databases", ({ database: server }) => {
  const opened: Database[] = []
  afterAll(() => Promise.all(opened.map(database => database.close())))

  /** Opens the database `name` of the server of the tests; it closes after the block unless the test closes it. */
  function connect(name: string): Database {
    const database = createDatabase({
      driver: postgresJsDriver(postgres(process.env.DATABASE_URL!, { database: name })),
    })
    opened.push(database)
    return database
  }

  /** Creates a template with a table `form` of one record. */
  async function createTemplate() {
    const template = await createTemporaryDatabase(server)
    try {
      await using database = connect(template.name)
      await database.script(
        "CREATE TABLE form (id integer PRIMARY KEY, name text NOT NULL); INSERT INTO form VALUES (1, 'Survey')",
      )
    } catch (error) {
      await template.drop()
      throw error
    }
    return template
  }

  const readNames = (database: Database) =>
    database.query`SELECT string_agg(name, ', ' ORDER BY id) FROM form`.get(text)

  const databaseExists = (name: string) =>
    server.query`SELECT EXISTS (SELECT FROM pg_database WHERE datname = ${name})`.get(boolean)

  it("creates an empty database, and drops it", async () => {
    await using temporary = await createTemporaryDatabase(server)
    const database = connect(temporary.name)
    const tables = await database.query`
      SELECT count(*)::integer FROM pg_tables WHERE schemaname = 'public'
    `.get(integer)
    await database.close()
    expect(tables).toBe(0)
    expect(await databaseExists(temporary.name)).toBe(true)

    await temporary.drop()
    expect(await databaseExists(temporary.name)).toBe(false)
    // Dropping it again does nothing.
    await temporary.drop()
  })

  it("isolates committed changes between copies of a template", async () => {
    await using template = await createTemplate()
    await using copy1 = await createTemporaryDatabase(server, { template: template.name })
    await using copy2 = await createTemporaryDatabase(server, { template: template.name })
    await using database1 = connect(copy1.name)
    await using database2 = connect(copy2.name)

    await database1.query`INSERT INTO form VALUES (2, 'Quiz')`

    expect(await readNames(database1)).toBe("Survey, Quiz")
    expect(await readNames(database2)).toBe("Survey")
  })

  it("lets one transaction wait for a lock held by another in the same copy", async () => {
    await using template = await createTemplate()
    await using copy = await createTemporaryDatabase(server, { template: template.name })
    await using database = connect(copy.name)
    const locked = Promise.withResolvers<void>()
    const unlock = Promise.withResolvers<void>()
    const locking = database.transaction(async () => {
      await database.query`UPDATE form SET name = name || ' 1' WHERE id = 1`
      locked.resolve()
      await unlock.promise
    })
    await Promise.race([locked.promise, locking])

    const waiting = database.transaction(async () => {
      await database.query`UPDATE form SET name = name || ' 2' WHERE id = 1`
    })
    try {
      await waitForLockedStatement(database, "UPDATE form")
    } finally {
      unlock.resolve()
      await Promise.all([locking, waiting])
    }

    expect(await readNames(database)).toBe("Survey 1 2")
  })

  it("drops a database with an open connection at the end of await using", async () => {
    let name: string
    {
      await using temporary = await createTemporaryDatabase(server)
      name = temporary.name
      await connect(name).query`SELECT 1`
    }
    expect(await databaseExists(name)).toBe(false)
  })
})
