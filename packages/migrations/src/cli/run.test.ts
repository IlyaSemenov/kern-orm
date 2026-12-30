import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"

import { createDatabase } from "kern-db"
import { bindSchema, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"
import postgres from "postgres"

import { describePostgres } from "../../testing/postgres"
import { createRejectingDriver } from "../../testing/rejecting-driver"
import { MigrationError } from "../error"
import type { MigrationHistory } from "../history"
import { defineMigrations } from "../history"
import type { MigrationTarget } from "../target"

import { usage } from "./args"
import type { MigrationCliOptions } from "./run"
import { runCli } from "./run"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
})

const schema = defineSchema({ form })

const history = defineMigrations({
  "0001_create_form": {
    up: "CREATE TABLE form (id integer PRIMARY KEY)",
    down: "DROP TABLE form",
  },
  "0002_create_user": {
    up: "CREATE TABLE app_user (id integer PRIMARY KEY)",
    down: "DROP TABLE app_user",
  },
})

/** Options of `run`: those of the command line and the history that it runs with. */
interface RunOptions extends Omit<MigrationCliOptions, "args"> {
  /** History of the command line; `history` by default. */
  readonly history?: MigrationHistory
}

/** Output of a run of the command line, with its exit code. */
interface CliRun {
  readonly exitCode: number
  readonly log: string[]
  readonly errors: unknown[]
}

/** History squashed after `0002_create_user`, which keeps no module of the replaced migrations. */
const squashedHistory = defineMigrations(
  {
    "0003_create_tag": {
      up: "CREATE TABLE tag (id integer PRIMARY KEY)",
      down: "DROP TABLE tag",
    },
  },
  {
    baseline: {
      migration: {
        up: "CREATE TABLE form (id integer PRIMARY KEY); CREATE TABLE app_user (id integer PRIMARY KEY)",
        down: "DROP TABLE app_user; DROP TABLE form",
      },
      replaces: ["0001_create_form", "0002_create_user"],
    },
  },
)

/** Runs the command line of `args` on `target` with the history of the options and records its output. */
async function run(
  target: MigrationTarget,
  args: string[],
  { history: runHistory = history, ...options }: RunOptions = {},
): Promise<CliRun> {
  const log: string[] = []
  const errors: unknown[] = []
  const exitCode = await runCli(
    target,
    runHistory,
    { ...options, args },
    {
      log: text => log.push(text),
      error: value => errors.push(value),
    },
  )
  return { exitCode, log, errors }
}

describePostgres("runCli", ({ database, driver, testTransaction, recordStatements }) => {
  const db = bindSchema(schema, database, { schemaName: "migrations_cli" })

  it("migrates, rolls back, and redoes migrations, and prints their keys", async () => {
    const runs = await testTransaction(async () => [
      await run(db, ["migrate", "1"]),
      await run(db, ["migrate"]),
      await run(db, ["migrate"]),
      await run(db, ["redo", "2"]),
      await run(db, ["rollback", "all"]),
      await run(db, ["rollback"]),
    ])

    expect(runs.map(({ exitCode, log }) => ({ exitCode, log }))).toEqual([
      { exitCode: 0, log: ["Applied 0001_create_form"] },
      { exitCode: 0, log: ["Applied 0002_create_user"] },
      { exitCode: 0, log: ["No pending migrations"] },
      {
        exitCode: 0,
        log: [
          "Rolled back 0002_create_user",
          "Rolled back 0001_create_form",
          "Applied 0001_create_form",
          "Applied 0002_create_user",
        ],
      },
      { exitCode: 0, log: ["Rolled back 0002_create_user", "Rolled back 0001_create_form"] },
      { exitCode: 0, log: ["No applied migrations"] },
    ])
  })

  it("prints the status of the applied, pending, and unknown migrations of the schema", async () => {
    const result = await testTransaction(async () => {
      await run(db, ["migrate", "1"])
      await database.script(
        "INSERT INTO migrations_cli.kern_migration (key) VALUES ('0003_create_tag')",
      )
      return await run(db, ["status"])
    })

    expect(result).toEqual({
      exitCode: 0,
      log: [
        'Migrations of schema "migrations_cli":',
        "  applied  0001_create_form",
        "  pending  0002_create_user",
        "  unknown  0003_create_tag",
      ],
      errors: [],
    })
  })

  it("prints each key that a baseline records and removes, and the status of the keys of the schema, also of replaced migrations without modules", async () => {
    const options = { history: squashedHistory }

    const runs = await testTransaction(async () => [
      await run(db, ["status"], options),
      await run(db, ["migrate", "1"], options),
      await run(db, ["status"], options),
      await run(db, ["migrate"], options),
      await run(db, ["rollback", "all"], options),
    ])

    expect(runs.map(({ exitCode, log }) => ({ exitCode, log }))).toEqual([
      {
        exitCode: 0,
        log: [
          'Migrations of schema "migrations_cli":',
          "  pending  0001_create_form",
          "  pending  0002_create_user",
          "  pending  0003_create_tag",
        ],
      },
      { exitCode: 0, log: ["Applied 0001_create_form", "Applied 0002_create_user"] },
      {
        exitCode: 0,
        log: [
          'Migrations of schema "migrations_cli":',
          "  applied  0001_create_form",
          "  applied  0002_create_user",
          "  pending  0003_create_tag",
        ],
      },
      { exitCode: 0, log: ["Applied 0003_create_tag"] },
      {
        exitCode: 0,
        log: [
          "Rolled back 0003_create_tag",
          "Rolled back 0002_create_user",
          "Rolled back 0001_create_form",
        ],
      },
    ])
  })

  it("prints a pending migration before an applied one at its place in the status", async () => {
    const result = await testTransaction(async () => {
      await run(db, ["migrate", "1"])
      await database.script(
        "UPDATE migrations_cli.kern_migration SET key = '0002_create_user' WHERE key = '0001_create_form'",
      )
      return await run(db, ["status"])
    })

    expect(result.log).toEqual([
      'Migrations of schema "migrations_cli":',
      "  pending  0001_create_form",
      "  applied  0002_create_user",
    ])
  })

  it("targets the schema of --schema instead of that of the Db", async () => {
    const result = await testTransaction(async () => {
      await run(db, ["migrate", "--schema", "migrations_cli_2"])
      return await run(db, ["status", "-s", "migrations_cli_2"])
    })

    expect(result.log).toEqual([
      'Migrations of schema "migrations_cli_2":',
      "  applied  0001_create_form",
      "  applied  0002_create_user",
    ])
  })

  it("runs a command on a Driver, and leaves the driver open", async () => {
    const args = ["--schema", "migrations_cli_driver"]
    let runs: CliRun[] = []
    try {
      runs = [
        await run(driver, ["migrate", ...args]),
        await run(driver, ["status", ...args]),
        await run(driver, ["rollback", "all", ...args]),
      ]
    } finally {
      await driver.executeScript("DROP SCHEMA IF EXISTS migrations_cli_driver CASCADE")
    }

    expect(runs.map(({ exitCode, log }) => ({ exitCode, log }))).toEqual([
      { exitCode: 0, log: ["Applied 0001_create_form", "Applied 0002_create_user"] },
      {
        exitCode: 0,
        log: [
          'Migrations of schema "migrations_cli_driver":',
          "  applied  0001_create_form",
          "  applied  0002_create_user",
        ],
      },
      { exitCode: 0, log: ["Rolled back 0002_create_user", "Rolled back 0001_create_form"] },
    ])
  })

  it("names --schema when the function of the schema of a Db throws, such as without a current tenant", async () => {
    const failure = new Error("No tenant in the context")
    const tenantDb = bindSchema(schema, database, {
      schemaName: () => {
        throw failure
      },
    })

    const result = await testTransaction(async () => ({
      withoutSchema: await run(tenantDb, ["migrate"]),
      withSchema: await run(tenantDb, ["migrate", "--schema", "migrations_cli"]),
    }))

    expect(result.withoutSchema.exitCode).toBe(1)
    expect(result.withoutSchema.errors).toEqual([expect.any(Error)])
    expect(result.withoutSchema.errors[0]).toMatchObject({
      message:
        "Cannot resolve the PostgreSQL schema of the target: No tenant in the context; pass --schema",
      cause: failure,
    })
    expect(result.withSchema.log).toEqual(["Applied 0001_create_form", "Applied 0002_create_user"])
  })

  it("reads the schema of a Db once, and not with --schema", async () => {
    let reads = 0
    const target = {
      $database: database,
      get $schemaName() {
        reads++
        return undefined
      },
    }

    const result = await testTransaction(async () => {
      await database.script("CREATE SCHEMA migrations_cli_current")
      const withoutSchema = await database.transaction(() => run(target, ["status"]), {
        searchPath: ["migrations_cli_current"],
      })
      const readsWithoutSchema = reads
      await run(target, ["status", "--schema", "migrations_cli"])
      return { log: withoutSchema.log, readsWithoutSchema, reads }
    })

    expect(result).toEqual({
      log: [
        'Migrations of schema "migrations_cli_current":',
        "  pending  0001_create_form",
        "  pending  0002_create_user",
      ],
      readsWithoutSchema: 1,
      reads: 1,
    })
  })

  it("prints the error of a command and exits with 1", async () => {
    const result = await testTransaction(async () => {
      await database.script(
        "CREATE SCHEMA migrations_cli; CREATE TABLE migrations_cli.form (id integer)",
      )
      return await run(db, ["migrate"])
    })

    expect(result.exitCode).toBe(1)
    expect(result.log).toEqual([])
    expect(result.errors).toEqual([expect.any(MigrationError)])
    expect((result.errors[0] as Error).message).toBe(
      'Migration 0001_create_form failed in up of step 1: relation "form" already exists',
    )
  })

  it("prints a usage error with a hint and exits with 1 before any statement", async () => {
    let result: CliRun | undefined
    const statements = await recordStatements(async () => {
      result = await run(db, ["rollback", "0"])
    })

    expect(statements).toEqual([])
    expect(result).toEqual({
      exitCode: 1,
      log: [],
      errors: [
        "The count of rollback must be a positive integer or all, not 0\nRun with --help to list the commands.",
      ],
    })
  })
})

describe("runCli without a database", () => {
  const db = createDatabase({ driver: createRejectingDriver() })

  it("prints the TypeError of a value that is not a target, such as a client of PostgreSQL, and exits with 1", async () => {
    // postgres.js connects only at the first query, which the command never sends.
    const sql = postgres("postgres://localhost/none")

    expect(await run(sql as never, ["migrate"])).toEqual({
      exitCode: 1,
      log: [],
      errors: [
        new TypeError(
          "The target of migrations must be a Db of kern-orm, or a Database or a driver of kern-db",
        ),
      ],
    })
  })

  it("prints the TypeError of an unknown option, such as a misspelled args, before parsing the command, and exits with 1", async () => {
    expect(await run(db, ["--help"], { arg: ["migrate"] } as object)).toEqual({
      exitCode: 1,
      log: [],
      errors: [new TypeError('runMigrationCli has no option "arg"')],
    })
  })

  it("prints the usage of --help, and the usage as an error without a command", async () => {
    expect(await run(db, ["--help"])).toEqual({ exitCode: 0, log: [usage], errors: [] })
    expect(await run(db, [])).toEqual({ exitCode: 1, log: [], errors: [usage] })
  })

  describe("new", () => {
    let root: string

    beforeEach(async () => {
      root = await mkdtemp(join(tmpdir(), "kern-migrations-cli-"))
    })

    afterEach(async () => {
      await rm(root, { recursive: true, force: true })
    })

    it("creates the module of the next migration in the directory of a URL, writes the list module, and prints their paths", async () => {
      const directory = pathToFileURL(join(root, "migrations/"))

      const result = await run(db, ["new", "create_tag"], {
        directory,
        listModule: { path: new URL("index.ts", directory), extensions: false },
      })

      expect(result).toEqual({
        exitCode: 0,
        log: [
          `Created ${relative(process.cwd(), join(root, "migrations/0003_create_tag.ts"))}`,
          `Wrote ${relative(process.cwd(), join(root, "migrations/index.ts"))}`,
        ],
        errors: [],
      })
      expect((await readdir(join(root, "migrations"))).sort()).toEqual([
        "0003_create_tag.ts",
        "index.ts",
      ])
    })

    it("numbers the next migration after the keys that a baseline replaces, also those without modules", async () => {
      const result = await run(db, ["new", "create_job"], {
        directory: join(root, "migrations"),
        history: defineMigrations(
          {},
          {
            baseline: {
              migration: { up: "CREATE TABLE form (id integer PRIMARY KEY)", irreversible: true },
              replaces: ["0001_create_form", "0002_create_user"],
            },
          },
        ),
      })

      expect(result.log).toEqual([
        `Created ${relative(process.cwd(), join(root, "migrations/0003_create_job.ts"))}`,
      ])
      expect(await readFile(join(root, "migrations/0003_create_job.ts"), "utf8")).toContain(
        "addColumn(",
      )
    })

    it("takes a list module of a path", async () => {
      const directory = join(root, "migrations")

      const result = await run(db, ["new", "create_tag"], {
        directory,
        listModule: join(root, "migrations.ts"),
      })

      expect(result.log[1]).toBe(`Wrote ${relative(process.cwd(), join(root, "migrations.ts"))}`)
    })

    it("creates a migration from a dump of the schema of --schema, ignoring the template of the options", async () => {
      const dump = join(root, "dump.sql")
      await writeFile(dump, "CREATE SCHEMA app;\n\nCREATE TABLE app.form ();\n")
      const directory = join(root, "migrations")

      const result = await run(
        db,
        ["new", "create_schema", "--from-dump", dump, "--schema", "app"],
        {
          directory,
          listModule: join(directory, "index.ts"),
          template: () => {
            throw new Error("The command must not use the template")
          },
        },
      )

      expect(result).toEqual({
        exitCode: 0,
        log: [
          `Created ${relative(process.cwd(), join(directory, "0003_create_schema.ts"))}`,
          `Created ${relative(process.cwd(), join(directory, "0003_create_schema.sql"))}`,
          `Wrote ${relative(process.cwd(), join(directory, "index.ts"))}`,
        ],
        errors: [],
      })
      expect(await readFile(join(directory, "0003_create_schema.ts"), "utf8")).toContain(
        'new URL("./0003_create_schema.sql", import.meta.url)',
      )
      expect(await readFile(join(directory, "0003_create_schema.sql"), "utf8")).toContain(
        "\nCREATE TABLE form ();\n",
      )
    })

    it("writes nothing when it cannot convert the dump", async () => {
      const dump = join(root, "dump.sql")
      await writeFile(dump, "DROP TABLE public.form;\n")

      const result = await run(db, ["new", "create_schema", "--from-dump", dump], {
        directory: join(root, "migrations"),
        listModule: join(root, "migrations.ts"),
      })

      expect(result).toEqual({
        exitCode: 1,
        log: [],
        errors: [
          new Error(
            "The dump has DROP: run pg_dump with --schema-only, and without --clean and --create",
          ),
        ],
      })
      expect(await readdir(root)).toEqual(["dump.sql"])
    })

    it("requires the directory option", async () => {
      const result = await run(db, ["new", "create_tag"])

      expect(result).toEqual({
        exitCode: 1,
        log: [],
        errors: [new Error("The command new requires the directory option of runMigrationCli")],
      })
    })

    it("reports an unknown listModule option and writes nothing", async () => {
      const listModule = { path: join(root, "migrations.ts"), extension: false } as never

      expect(await run(db, ["new", "create_tag"], { directory: root, listModule })).toEqual({
        exitCode: 1,
        log: [],
        errors: [new TypeError('listModule has no option "extension"')],
      })
      expect(await readdir(root)).toEqual([])
    })

    it("prints the TypeError of an object of migrations in place of a history and writes nothing", async () => {
      const result = await run(db, ["new", "create_tag"], {
        directory: root,
        history: { "0001_create_form": { up: "SELECT 1", down: null } } as never,
      })

      expect(result).toEqual({
        exitCode: 1,
        log: [],
        errors: [
          new TypeError(
            "The history of migrations must be the result of defineMigrations(migrations)",
          ),
        ],
      })
      expect(await readdir(root)).toEqual([])
    })
  })
})
