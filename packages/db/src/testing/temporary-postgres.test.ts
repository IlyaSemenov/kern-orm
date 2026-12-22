import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"

import { getRejection } from "@kern-orm/test-harness/errors"
import {
  canStartPostgres,
  createBinDir,
  createServerRoot,
  findServers,
  removeServerRoot,
} from "@kern-orm/test-harness/temporary-postgres"
import { Pool } from "pg"
import postgres from "postgres"

import { createDatabase } from "../database"
import { bunSqlDriver } from "../drivers/bun-sql"
import { nodePostgresDriver } from "../drivers/node-postgres"
import { postgresJsDriver } from "../drivers/postgres-js"
import { boolean } from "../type/builtins/boolean"
import { integer } from "../type/builtins/numeric"
import { text } from "../type/builtins/text"

import { startTemporaryPostgres } from "./temporary-postgres"

describe.skipIf(!canStartPostgres)("startTemporaryPostgres", () => {
  const { TMPDIR } = process.env
  /** Temporary directory of the test, where the servers keep their files. */
  let root: string

  beforeEach(() => {
    root = createServerRoot()
    process.env.TMPDIR = root
  })

  afterEach(() => {
    if (TMPDIR === undefined) {
      delete process.env.TMPDIR
    } else {
      process.env.TMPDIR = TMPDIR
    }
    removeServerRoot(root)
  })

  it("starts an empty server, and deletes its files on stop", async () => {
    const server = await startTemporaryPostgres()
    {
      await using database = createDatabase({
        driver: postgresJsDriver(postgres(server.getUrl())),
      })
      const tables = await database.query`
        SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace
      `.get(integer)
      expect(tables).toBe(0)
    }
    expect(findServers(root).running).toBe(true)

    await server.stop()
    expect(findServers(root)).toEqual({ directories: [], running: false })
  })

  it("gives the URL of another database", async () => {
    await using server = await startTemporaryPostgres()
    await using database = createDatabase({
      driver: postgresJsDriver(postgres(server.getUrl())),
    })
    await database.query`CREATE DATABASE "My app"`
    await using other = createDatabase({
      driver: postgresJsDriver(postgres(server.getUrl("My app"))),
    })

    expect(await other.query`SELECT current_database()::text`.get(text)).toBe("My app")
  })

  it("isolates the databases of servers started concurrently", async () => {
    await using servers = new AsyncDisposableStack()
    const starting = [startTemporaryPostgres(), startTemporaryPostgres()] as const
    for (const start of starting) {
      // When one start fails, the other one still ends before the files are deleted.
      servers.defer(() =>
        start.then(
          server => server.stop(),
          () => {},
        ),
      )
    }
    const [server1, server2] = await Promise.all(starting)
    await using database1 = createDatabase({
      driver: postgresJsDriver(postgres(server1.getUrl())),
    })
    await using database2 = createDatabase({
      driver: postgresJsDriver(postgres(server2.getUrl())),
    })
    await database1.query`CREATE TABLE form (id integer)`

    const found = await database2.query`SELECT to_regclass('form') IS NULL`.get(boolean)
    expect(found).toBe(true)
  })

  it("stops once with an open connection and repeated calls", async () => {
    const server = await startTemporaryPostgres()
    const sql = postgres(server.getUrl(), { max: 1, onnotice() {} })
    await sql`SELECT 1`

    const stopping = server.stop()
    expect(server.stop()).toBe(stopping)
    await stopping
    await server[Symbol.asyncDispose]()

    expect(findServers(root)).toEqual({ directories: [], running: false })
    await sql.end()
  })

  describe("with settings of another server in the environment", () => {
    const settings = {
      PGDATA: "/nonexistent",
      PGDATABASE: "template1",
      PGHOST: "192.0.2.1",
      PGPASSWORD: "wrong",
      PGPORT: "1",
      PGSSLMODE: "require",
      PGUSER: "wrong",
    }
    const saved = Object.keys(settings).map(name => [name, process.env[name]] as const)

    beforeEach(() => {
      Object.assign(process.env, settings)
    })

    afterEach(() => {
      for (const [name, value] of saved) {
        if (value === undefined) {
          delete process.env[name]
        } else {
          process.env[name] = value
        }
      }
    })

    it("connects every client to the started server", async () => {
      await using server = await startTemporaryPostgres()
      const url = server.getUrl()
      const drivers = [
        postgresJsDriver(postgres(url)),
        nodePostgresDriver(new Pool({ connectionString: url })),
      ]
      if (process.versions.bun) {
        // Bun SQL takes PGDATABASE over the database of any URL, but not over its option.
        drivers.push(bunSqlDriver(new Bun.SQL(url, { database: "postgres", prepare: false })))
      }

      for (const driver of drivers) {
        await using database = createDatabase({ driver })
        const connection = await database.query`
          SELECT current_database() || ' ' || current_user || ' ' || current_setting('data_directory')
        `.get(text)
        expect(connection).toStartWith("postgres postgres ")
        expect(connection).toContain(`${root}/kern-postgres-`)
      }
    })
  })

  describe("failures", () => {
    it("rejects without the server programs", async () => {
      expect(await getRejection(startTemporaryPostgres({ binDir: root }))).toEqual(
        new Error(
          "Cannot start a temporary PostgreSQL server: the server programs initdb and pg_ctl are not found: install the PostgreSQL server, or pass their directory as binDir",
        ),
      )
    })

    it("rejects with the output of initdb when it fails, and deletes its files", async () => {
      const binDir = createBinDir(root, {
        initdb: "echo 'ICU is not supported in this build'; exit 1",
      })

      expect(await getRejection(startTemporaryPostgres({ binDir }))).toEqual(
        new Error("Cannot start a temporary PostgreSQL server: ICU is not supported in this build"),
      )
      expect(findServers(root)).toEqual({ directories: [], running: false })
    })

    it("does not start a server whose settings it cannot write", async () => {
      const binDir = createBinDir(root, {
        initdb: `"$real" "$@"; chmod 400 "$2/postgresql.conf"; exit 0`,
        pg_ctl: `mkdir "$(dirname "$0")/called"`,
      })

      const error = await getRejection(startTemporaryPostgres({ binDir }))
      expect((error as Error).message).toContain("Permission denied")
      expect(existsSync(join(binDir, "called"))).toBe(false)
      expect(findServers(root)).toEqual({ directories: [], running: false })
    })

    it("rejects a path of the temporary directory that is too long for a Unix socket", async () => {
      const longDir = join(root, "long".repeat(20))
      mkdirSync(longDir)
      process.env.TMPDIR = longDir

      expect(await getRejection(startTemporaryPostgres())).toEqual(
        new Error(
          `Cannot start a temporary PostgreSQL server: the path of the temporary directory is too long for a Unix socket: set TMPDIR to a shorter one than ${longDir}`,
        ),
      )
      expect(findServers(longDir)).toEqual({ directories: [], running: false })
    })

    it("stops a server that runs although its start failed", async () => {
      const binDir = createBinDir(root, {
        pg_ctl: `if [ "$1" = start ]; then "$real" "$@"; echo 'timed out'; exit 1; fi`,
      })

      const error = await getRejection(startTemporaryPostgres({ binDir }))
      expect((error as Error).message).toContain("timed out")
      expect(findServers(root)).toEqual({ directories: [], running: false })
    })

    // 1 is a failure of pg_ctl itself, and 4 an inaccessible data directory.
    it.each([1, 4])(
      "stops a server when the first check of its status exits with %d",
      async code => {
        const binDir = createBinDir(root, {
          pg_ctl: `[ "$1" = status ] && mkdir "$(dirname "$0")/checked" 2>/dev/null && exit ${code}`,
        })
        const server = await startTemporaryPostgres({ binDir })
        await server.stop()

        expect(existsSync(join(binDir, "checked"))).toBe(true)
        expect(findServers(root)).toEqual({ directories: [], running: false })
      },
    )

    it("rejects and keeps the files when it cannot confirm that the server stopped", async () => {
      // The successful stops leave no pauses between the attempts.
      const binDir = createBinDir(root, {
        pg_ctl: `case "$1" in status) exit 1;; stop) "$real" "$@"; exit 0;; esac`,
      })
      const server = await startTemporaryPostgres({ binDir })
      const error = await getRejection(server.stop())

      const { directories } = findServers(root)
      expect(error).toEqual(
        new Error(`Cannot stop the temporary PostgreSQL server in ${root}/${directories[0]}`),
      )
    })
  })
})
