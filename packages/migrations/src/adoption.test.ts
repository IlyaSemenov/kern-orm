import { expect, it } from "bun:test"

import { getRejection } from "@kern-orm/test-harness/errors"
import * as t from "kern-db/types"

import { describePostgres } from "../testing/postgres"

import { MigrationError } from "./error"
import { adoptOrCreate } from "./helpers/adopt-or-create"
import { defineMigrations } from "./history"
import { getMigrationStatus, migrate, redo, rollback } from "./migrate"
import type { Migration, SchemaAdoption } from "./migration"
import { verifyMigrations } from "./verification/verify"

const schemaName = "migrations_adopted"
const target = { schemaName }

const createForm = {
  up: "CREATE TABLE form (id integer PRIMARY KEY, name text NOT NULL)",
  down: "DROP TABLE form",
}

const addFormSlug = {
  up: "ALTER TABLE form ADD COLUMN slug text",
  down: "ALTER TABLE form DROP COLUMN slug",
}

const when = "SELECT to_regclass('knex_migrations') IS NOT NULL"
const requireLast = "SELECT EXISTS (SELECT FROM knex_migrations WHERE name = 'last')"
const dropKnex = "DROP TABLE knex_migrations"
const insertLastMigration = "INSERT INTO knex_migrations (name) VALUES ('last')"

/** History of a migration that adopts a schema of Knex, dropping its table, and of a later migration. */
function createHistory(options: { migration?: Migration; adopt?: Partial<SchemaAdoption> } = {}) {
  return defineMigrations({
    "0001_create_schema": adoptOrCreate({
      migration: options.migration ?? createForm,
      adopt: { when, up: dropKnex, ...options.adopt },
    }),
    "0002_add_form_slug": addFormSlug,
  })
}

/** History of a migration that adopts a schema of Knex, keeping its table, with other options of `adopt`, and of a later migration. */
function createKeepingHistory(options: Partial<SchemaAdoption> = {}) {
  return defineMigrations({
    "0001_create_schema": adoptOrCreate({
      migration: createForm,
      adopt: {
        when,
        acceptDifference: difference => difference.name === "knex_migrations",
        ...options,
      },
    }),
    "0002_add_form_slug": addFormSlug,
  })
}

/** History of a migration that adopts a schema of Knex without the structure check. */
function createUncheckedHistory(
  options: Pick<SchemaAdoption, "require" | "up"> & { searchPath?: string[] } = {},
) {
  const { searchPath, ...adopt } = options
  return defineMigrations(
    {
      "0001_create_schema": adoptOrCreate({
        migration: createForm,
        adopt: { when, checkStructure: false, ...adopt },
      }),
    },
    searchPath === undefined ? {} : { searchPath },
  )
}

describePostgres("adoptOrCreate in migrate", ({ database, testTransaction }) => {
  /** Creates the schema that Knex built with `script`, whose unqualified names resolve in it. */
  async function createKnexSchema(script: string, name = schemaName): Promise<void> {
    await database.script(`CREATE SCHEMA "${name}"`)
    await database.transaction(
      () =>
        database.script(
          `CREATE TABLE knex_migrations (id serial PRIMARY KEY, name text);${script}`,
        ),
      { searchPath: [name] },
    )
  }

  /** Sets a role that may create objects in the target schema, but no schema in the database. */
  async function setRestrictedRole(): Promise<void> {
    await database.script(`
      CREATE ROLE migrations_adoption_restricted;
      GRANT migrations_adoption_restricted TO CURRENT_USER;
      GRANT USAGE, CREATE ON SCHEMA ${schemaName} TO migrations_adoption_restricted;
      SET LOCAL ROLE migrations_adoption_restricted;
    `)
  }

  /** Lists the tables of the target schema and the temporary schemas that a check left. */
  async function listTables(): Promise<string[]> {
    const { rows } = await database.execute({
      text: "SELECT relname FROM pg_class WHERE relkind = 'r' AND relnamespace = to_regnamespace($1) UNION ALL SELECT nspname FROM pg_namespace WHERE nspname LIKE 'kern_verify_%' ORDER BY 1",
      parameters: [schemaName],
    })
    return rows.map(row => row[0]!)
  }

  /** Migrates a schema that Knex built with `script`, which must fail, and returns the error and the tables after it. */
  const migrateDifferent = (script: string, history = createHistory()) =>
    testTransaction(async () => {
      await createKnexSchema(script)
      const error = (await getRejection(migrate(database, history, target))) as MigrationError
      return { error, tables: await listTables() }
    })

  it("creates the schema on a new target", async () => {
    const result = await testTransaction(async () => ({
      keys: await migrate(database, createHistory(), target),
      tables: await listTables(),
    }))

    expect(result).toEqual({
      keys: ["0001_create_schema", "0002_add_form_slug"],
      tables: ["form", "kern_migration"],
    })
  })

  it("creates the schema on a new target when a later schema of the search path has the table of the previous migrator", async () => {
    const shared = "migrations_adopted_shared"
    const history = createUncheckedHistory({ up: dropKnex, searchPath: [shared] })

    const { tables, sharedTable } = await testTransaction(async () => {
      await createKnexSchema("", shared)
      await migrate(database, history, target)
      const { rows } = await database.execute({
        text: `SELECT to_regclass('${shared}.knex_migrations') IS NOT NULL`,
        parameters: [],
      })
      return { tables: await listTables(), sharedTable: rows[0]![0] }
    })

    expect(tables).toEqual(["form", "kern_migration"])
    expect(sharedTable).toBe("t")
  })

  it("adopts the schema of the previous migrator with its rows, and applies the later migrations to it", async () => {
    const result = await testTransaction(async () => {
      await createKnexSchema(`${createForm.up}; INSERT INTO form VALUES (1, 'Survey')`)
      const keys = await migrate(database, createHistory(), target)
      const { rows } = await database.execute({
        text: `SELECT id, name, slug FROM ${schemaName}.form`,
        parameters: [],
      })
      return { keys, rows, tables: await listTables() }
    })

    expect(result).toEqual({
      keys: ["0001_create_schema", "0002_add_form_slug"],
      rows: [["1", "Survey", null]],
      tables: ["form", "kern_migration"],
    })
  })

  it("adopts a schema without adopt.up, keeping the accepted tables of the previous migrator", async () => {
    const result = await testTransaction(async () => {
      await createKnexSchema(createForm.up)
      return {
        keys: await migrate(database, createKeepingHistory(), target),
        tables: await listTables(),
      }
    })

    expect(result).toEqual({
      keys: ["0001_create_schema", "0002_add_form_slug"],
      tables: ["form", "kern_migration", "knex_migrations"],
    })
  })

  it("adopts the schema by a baseline, recording the keys that it replaces", async () => {
    const history = defineMigrations(
      { "0003_add_form_slug": { up: "ALTER TABLE form ADD COLUMN slug text", irreversible: true } },
      {
        baseline: {
          migration: adoptOrCreate({ migration: createForm, adopt: { when, up: dropKnex } }),
          replaces: ["0001_create_schema", "0002_add_form_name"],
        },
      },
    )

    const status = await testTransaction(async () => {
      await createKnexSchema(createForm.up)
      await migrate(database, history, target)
      return await getMigrationStatus(database, history, target)
    })

    expect(status).toMatchObject({
      applied: ["0001_create_schema", "0002_add_form_name", "0003_add_form_slug"],
      pending: [],
    })
  })

  it("checks the structure after adopt.up, which may fix a known difference", async () => {
    const history = createHistory({
      adopt: {
        up: async database => {
          await database.script(dropKnex)
          await database.query`ALTER TABLE form ALTER COLUMN name SET NOT NULL`
        },
      },
    })

    const keys = await testTransaction(async () => {
      await createKnexSchema("CREATE TABLE form (id integer PRIMARY KEY, name text)")
      return await migrate(database, history, target)
    })

    expect(keys).toEqual(["0001_create_schema", "0002_add_form_slug"])
  })

  it("chooses between adopting and creating with a when callback", async () => {
    const migrateWith = (exists: boolean) =>
      testTransaction(async () => {
        if (exists) {
          await createKnexSchema(createForm.up)
        }
        const history = createHistory({
          adopt: {
            when: async database =>
              await database.query`SELECT to_regclass('knex_migrations') IS NOT NULL`.get(
                t.boolean,
              ),
          },
        })
        return await migrate(database, history, target)
      })

    const keys = ["0001_create_schema", "0002_add_form_slug"]
    expect(await migrateWith(true)).toEqual(keys)
    expect(await migrateWith(false)).toEqual(keys)
  })

  it("adopts a schema that satisfies adopt.require, which reads the tables that adopt.up drops", async () => {
    const result = await testTransaction(async () => {
      await createKnexSchema(`${createForm.up}; ${insertLastMigration}`)
      return {
        keys: await migrate(database, createHistory({ adopt: { require: requireLast } }), target),
        tables: await listTables(),
      }
    })

    expect(result).toEqual({
      keys: ["0001_create_schema", "0002_add_form_slug"],
      tables: ["form", "kern_migration"],
    })
  })

  it("rejects a schema that does not satisfy adopt.require, also with checkStructure disabled, and changes nothing", async () => {
    for (const options of [{}, { checkStructure: false }]) {
      const { error, tables } = await migrateDifferent(
        createForm.up,
        createHistory({ adopt: { require: requireLast, ...options } }),
      )

      expect(error).toBeInstanceOf(MigrationError)
      expect(error).toMatchObject({
        message: `Migration 0001_create_schema cannot adopt schema ${schemaName}: adopt.require returned false: check that the previous migrator applied its last migration`,
        key: "0001_create_schema",
        step: 1,
        direction: "up",
      })
      expect(tables).toEqual(["form", "knex_migrations"])
    }
  })

  it("rejects a schema when only a later schema of the search path satisfies adopt.require", async () => {
    const shared = "migrations_adopted_shared"
    const { error, tables } = await migrateDifferent(
      `CREATE SCHEMA ${shared}; CREATE TABLE ${shared}.last_migration ()`,
      createUncheckedHistory({
        require: "SELECT to_regclass('last_migration') IS NOT NULL",
        searchPath: [shared],
      }),
    )

    expect(error.message).toContain("adopt.require returned false")
    expect(tables).toEqual(["knex_migrations"])
  })

  it("includes the error message of a require callback in the migration error", async () => {
    const history = createHistory({
      adopt: {
        require: async database => {
          const names = await database.query`SELECT name FROM knex_migrations`.pluck(t.text)
          if (!names.includes("last")) {
            throw new Error("Apply the migrations of Knex first")
          }
          return true
        },
      },
    })

    const { error, tables } = await migrateDifferent(createForm.up, history)
    const keys = await testTransaction(async () => {
      await createKnexSchema(`${createForm.up}; ${insertLastMigration}`)
      return await migrate(database, history, target)
    })

    expect(error.message).toBe(
      `Migration 0001_create_schema cannot adopt schema ${schemaName}: Apply the migrations of Knex first`,
    )
    expect(tables).toEqual(["form", "knex_migrations"])
    expect(keys).toEqual(["0001_create_schema", "0002_add_form_slug"])
  })

  it("creates the schema on a new target without checking adopt.require", async () => {
    const keys = await testTransaction(() =>
      migrate(database, createHistory({ adopt: { require: requireLast } }), target),
    )

    expect(keys).toEqual(["0001_create_schema", "0002_add_form_slug"])
  })

  it("rejects a schema with another structure, listing the differences, and changes nothing", async () => {
    const { error, tables } = await migrateDifferent(
      "CREATE TABLE form (id integer PRIMARY KEY, name text); CREATE INDEX form_name_idx ON form (name)",
    )

    expect(error).toBeInstanceOf(MigrationError)
    expect(error).toMatchObject({
      message: `Migration 0001_create_schema cannot adopt schema ${schemaName}: its structure differs from the one that the migration builds (- migration, + schema):
  - column form.name text NOT NULL
  + column form.name text
  + index CREATE INDEX form_name_idx ON ${schemaName}.form USING btree (name)`,
      key: "0001_create_schema",
      step: 1,
      direction: "up",
      cause: {
        name: "StructureMismatchError",
        differences: [
          { type: "changed", object: "column", table: "form", name: "name" },
          { type: "unexpected", object: "index", table: "form", name: "form_name_idx" },
        ],
      },
    })
    expect(tables).toEqual(["form", "knex_migrations"])
  })

  it("rolls back adopt.up that fails", async () => {
    const { error, tables } = await migrateDifferent(
      createForm.up,
      createHistory({ adopt: { up: `${dropKnex}; DROP TABLE knex_migrations_lock` } }),
    )

    expect(error.message).toBe(
      `Migration 0001_create_schema cannot adopt schema ${schemaName}: table "knex_migrations_lock" does not exist`,
    )
    expect(error.cause).toMatchObject({ code: "42P01" })
    expect(tables).toEqual(["form", "knex_migrations"])
  })

  it("rejects a schema that lacks everything that the migration builds", async () => {
    const { error, tables } = await migrateDifferent("")

    expect(error.message).toEndWith("(- migration, + schema):\n  - table form")
    expect(tables).toEqual(["knex_migrations"])
  })

  it("rejects objects of another role", async () => {
    const { error } = await migrateDifferent(
      `${createForm.up}; CREATE ROLE migrations_adoption_owner; ALTER TABLE form OWNER TO migrations_adoption_owner`,
    )

    expect(error.message).toEndWith(
      "\n  - table form\n  + table form OWNER migrations_adoption_owner",
    )
  })

  it("adopts a schema with the differences that acceptDifference accepts, which stay", async () => {
    const history = createHistory({
      adopt: {
        acceptDifference: difference =>
          difference.type === "unexpected" &&
          (difference.name === "form_copy" ||
            difference.object === "view" ||
            difference.name === "note"),
      },
    })

    const result = await testTransaction(async () => {
      await createKnexSchema(`
        CREATE TABLE form (id integer PRIMARY KEY, note text, name text NOT NULL);
        CREATE TABLE form_copy (id serial PRIMARY KEY);
        CREATE VIEW form_name AS SELECT name FROM form;
      `)
      return {
        keys: await migrate(database, history, target),
        tables: await listTables(),
      }
    })

    expect(result).toEqual({
      keys: ["0001_create_schema", "0002_add_form_slug"],
      tables: ["form", "form_copy", "kern_migration"],
    })
  })

  it("lists only the differences that acceptDifference does not accept", async () => {
    const { error } = await migrateDifferent(
      `${createForm.up}; ALTER TABLE form ADD COLUMN note text; ALTER TABLE form ADD COLUMN status text NOT NULL`,
      createHistory({
        adopt: {
          acceptDifference: difference =>
            difference.type === "unexpected" && difference.name === "note",
        },
      }),
    )

    expect(error.message).toEndWith(
      "(- migration, + schema):\n  + column form.status text NOT NULL",
    )
  })

  it("adopts objects whose definitions name the schema, also a schema whose name needs quotes", async () => {
    const up = `
      CREATE TYPE status AS ENUM ('draft', 'published');
      CREATE TABLE form (id serial PRIMARY KEY, parent_id integer REFERENCES form, status status NOT NULL DEFAULT 'draft', slug text);
      CREATE INDEX form_slug_idx ON form (lower(slug)) WHERE status = 'published';
      CREATE STATISTICS form_stats ON status, slug FROM form;
      CREATE VIEW published_form AS SELECT * FROM form WHERE status = 'published';
      CREATE FUNCTION touch(form) RETURNS status LANGUAGE sql AS 'SELECT $1.status';
      CREATE FUNCTION touch() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
      CREATE TRIGGER form_touch BEFORE UPDATE ON form FOR EACH ROW EXECUTE FUNCTION touch();
      CREATE RULE form_log AS ON DELETE TO form DO ALSO SELECT * FROM form;
    `
    const name = "Tenant A"

    const keys = await testTransaction(async () => {
      await createKnexSchema(up, name)
      return await migrate(database, createHistory({ migration: { up, irreversible: true } }), {
        schemaName: name,
        count: 1,
      })
    })

    expect(keys).toEqual(["0001_create_schema"])
  })

  it("adopts a schema that contains an extension that the steps use", async () => {
    const up = "CREATE TABLE form (id integer PRIMARY KEY, name citext)"

    const keys = await testTransaction(async () => {
      await createKnexSchema(`CREATE EXTENSION citext; ${up}`)
      return await migrate(
        database,
        createHistory({
          migration: { up: `CREATE EXTENSION IF NOT EXISTS citext; ${up}`, irreversible: true },
        }),
        target,
      )
    })

    expect(keys).toEqual(["0001_create_schema", "0002_add_form_slug"])
  })

  it("rejects a database without an extension that the steps create", async () => {
    const { error } = await migrateDifferent(
      createForm.up,
      createHistory({
        migration: { up: `CREATE EXTENSION citext; ${createForm.up}`, irreversible: true },
      }),
    )

    expect(error.message).toEndWith("(- migration, + schema):\n  - extension citext")
  })

  it("reports a step that tries to create an existing table in the target schema", async () => {
    const { error, tables } = await migrateDifferent(
      createForm.up,
      createHistory({
        migration: { up: `CREATE TABLE ${schemaName}.form (id integer)`, irreversible: true },
      }),
    )

    expect(error.message).toBe(
      `Migration 0001_create_schema cannot adopt schema ${schemaName}: a step failed in the temporary schema: relation "form" already exists`,
    )
    expect(error.cause).toMatchObject({ code: "42P07" })
    expect(tables).toEqual(["form", "knex_migrations"])
  })

  it("rejects steps that use a table before they create it, in a schema without extensions", async () => {
    const { error, tables } = await migrateDifferent(
      createForm.up,
      createHistory({
        migration: {
          up: `INSERT INTO form VALUES (1, 'Survey'); ${createForm.up}`,
          irreversible: true,
        },
      }),
    )

    expect(error.message).toEndWith('relation "form" does not exist')
    expect(tables).toEqual(["form", "knex_migrations"])
  })

  it("rejects with a MigrationError when acceptDifference throws", async () => {
    const failure = new Error("Unknown difference")
    const { error } = await migrateDifferent(
      "",
      createHistory({
        adopt: {
          acceptDifference: () => {
            throw failure
          },
        },
      }),
    )

    expect(error).toEqual(
      new MigrationError(
        `Migration 0001_create_schema cannot adopt schema ${schemaName}: Unknown difference`,
        { key: "0001_create_schema", step: 1, direction: "up", cause: failure },
      ),
    )
  })

  it("rejects a role that may not create the temporary schema", async () => {
    const { error, role } = await testTransaction(async () => {
      await createKnexSchema(createForm.up)
      await setRestrictedRole()
      const error = (await getRejection(migrate(database, createKeepingHistory(), target))) as Error
      const { rows } = await database.execute({ text: "SELECT current_user", parameters: [] })
      return { error, role: rows[0]![0] }
    })

    // The enclosing transaction stays usable with its settings.
    expect(role).toBe("migrations_adoption_restricted")
    expect(error.message).toBe(
      `Migration 0001_create_schema cannot adopt schema ${schemaName}: role migrations_adoption_restricted cannot create the temporary schema for the structure check: grant it CREATE on the database, or set adopt.checkStructure to false`,
    )
  })

  it("rejects a result of when and require that is not one boolean", async () => {
    for (const name of ["when", "require"] as const) {
      for (const query of [
        "SELECT count(*) FROM knex_migrations",
        "SELECT 't'::text",
        "SELECT NULL::boolean",
        "SELECT true WHERE false",
        "SELECT true, true",
        "SELECT true FROM generate_series(1, 2)",
      ]) {
        const { error } = await migrateDifferent(
          createForm.up,
          createHistory({ adopt: { [name]: query } }),
        )
        expect(error.cause).toEqual(
          new TypeError(`The query of adopt.${name} must return one boolean`),
        )
      }
      const { error } = await migrateDifferent(
        createForm.up,
        createHistory({ adopt: { [name]: (async () => "knex_migrations") as never } }),
      )
      expect(error.cause).toEqual(
        new TypeError(`The function of adopt.${name} must return a boolean`),
      )
    }
  })

  it("compares the table of versions of another history of the schema, unlike its own", async () => {
    const jobs = defineMigrations(
      { "0001_create_job": { up: "CREATE TABLE job ()", down: "DROP TABLE job" } },
      { tableName: "job_migration" },
    )

    const error = await testTransaction(async () => {
      await createKnexSchema(createForm.up)
      await migrate(database, jobs, target)
      return (await getRejection(migrate(database, createHistory(), target))) as Error
    })

    expect(error.message).toEndWith(
      "(- migration, + schema):\n  + table job\n  + table job_migration",
    )
  })

  it("runs the migration after a rollback, without asking adopt.when", async () => {
    let calls = 0
    const history = createKeepingHistory({
      when: async () => {
        calls++
        return true
      },
      up: "ALTER TABLE form ALTER COLUMN name SET NOT NULL",
    })

    const result = await testTransaction(async () => {
      await createKnexSchema("CREATE TABLE form (id integer PRIMARY KEY, name text)")
      await migrate(database, history, target)
      const redone = await redo(database, history, { ...target, count: 2 })
      await rollback(database, history, { ...target, count: "all" })
      return {
        redone,
        rolledBack: await listTables(),
        keys: await migrate(database, history, target),
        tables: await listTables(),
      }
    })

    expect(result).toEqual({
      redone: ["0001_create_schema", "0002_add_form_slug"],
      rolledBack: ["kern_migration", "knex_migrations"],
      keys: ["0001_create_schema", "0002_add_form_slug"],
      tables: ["form", "kern_migration", "knex_migrations"],
    })
    expect(calls).toBe(1)
  })

  it("adopts a schema of any structure with checkStructure disabled, by a role that may not create a schema", async () => {
    const history = createUncheckedHistory()

    const keys = await testTransaction(async () => {
      await createKnexSchema("CREATE TABLE note ()")
      await setRestrictedRole()
      return await migrate(database, history, target)
    })

    expect(keys).toEqual(["0001_create_schema"])
  })

  it("asks adopt.when and runs adopt.up with checkStructure disabled", async () => {
    const history = createUncheckedHistory({ up: dropKnex })

    const adopted = await testTransaction(async () => {
      await createKnexSchema("CREATE TABLE note ()")
      await migrate(database, history, target)
      return await listTables()
    })
    const created = await testTransaction(async () => {
      await migrate(database, history, target)
      return await listTables()
    })

    expect(adopted).toEqual(["kern_migration", "note"])
    expect(created).toEqual(["form", "kern_migration"])
  })

  it("lets verifyMigrations check the steps that create the schema", async () => {
    await testTransaction(() => verifyMigrations(database, createHistory()))
  })
})
