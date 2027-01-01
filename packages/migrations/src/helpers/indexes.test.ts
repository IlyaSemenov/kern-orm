import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { Database } from "kern-db"
import { literal, sql } from "kern-db"
import * as t from "kern-db/types"

import { describePooledPostgres, describePostgres } from "../../testing/postgres"
import type { MigrationChange } from "../migration"
import { runChange } from "../migration"

import {
  createIndex,
  createSingletonIndex,
  dropIndex,
  dropSingletonIndex,
  renameIndex,
} from "./indexes"
import { applyStep, describeHelperSchema, inHelperSchema, inHelperSession } from "./testing"

describe("createIndex", () => {
  it("creates an index of the name that PostgreSQL gives it, and drops it", () => {
    expect(createIndex("form_field", ["form_id", "position"])).toEqual({
      up: 'CREATE INDEX "form_field_form_id_position_idx" ON "form_field" (form_id, position)',
      down: 'DROP INDEX "form_field_form_id_position_idx"',
    })
  })

  it("creates an index with every option in the order of CREATE INDEX", () => {
    expect(
      createIndex("form_field", ["form_id", "position"], {
        unique: true,
        nullsNotDistinct: true,
        using: "btree",
        include: ["label"],
        with: "fillfactor = 70",
        where: "deleted_at IS NULL",
      }).up,
    ).toBe(
      'CREATE UNIQUE INDEX "form_field_form_id_position_label_idx" ON "form_field" USING btree (form_id, position) INCLUDE (label) NULLS NOT DISTINCT WITH (fillfactor = 70) WHERE deleted_at IS NULL',
    )
  })

  it("renders fragments as the elements, the storage parameters, and the condition", () => {
    expect(
      createIndex("form", [sql`lower(name)`], {
        name: "form_name_idx",
        with: sql`fillfactor = ${literal(70)}`,
        where: sql`status <> ${literal("archived")}`,
      }).up,
    ).toBe(
      `CREATE INDEX "form_name_idx" ON "form" (lower(name)) WITH (fillfactor = 70) WHERE status <> 'archived'`,
    )
  })

  it("ends the method, each element, and the storage parameters with a line break when they contain a line comment", () => {
    expect(
      createIndex("form_field", ["form_id -- form", "position"], {
        name: "form_field_idx",
        using: "btree -- default",
        include: ["label -- shown"],
        with: "fillfactor = 70 -- updated often",
      }).up,
    ).toBe(
      'CREATE INDEX "form_field_idx" ON "form_field" USING btree -- default\n (form_id -- form\n, position) INCLUDE (label -- shown\n) WITH (fillfactor = 70 -- updated often\n)',
    )
  })

  it("names an index by the rendered text of fragments of its columns", () => {
    expect(createIndex("form", [sql`name DESC`], { include: [sql`label`] }).up).toBe(
      'CREATE INDEX "form_name_label_idx" ON "form" (name DESC) INCLUDE (label)',
    )
  })

  it("names an index by its columns without their orderings, as PostgreSQL does", () => {
    expect(createIndex("form", ["created_at desc nulls last", "id DESC"]).up).toBe(
      'CREATE INDEX "form_created_at_id_idx" ON "form" (created_at desc nulls last, id DESC)',
    )
  })

  it("creates an index of expressions with its name", () => {
    expect(createIndex("form", ["lower(name)"], { name: "form_name_idx" })).toEqual({
      up: 'CREATE INDEX "form_name_idx" ON "form" (lower(name))',
      down: 'DROP INDEX "form_name_idx"',
    })
  })

  it("adds changes outside a transaction with concurrently, keeping up and down", () => {
    expect(createIndex("form_field", ["form_id"], { unique: true, concurrently: true })).toEqual({
      ...createIndex("form_field", ["form_id"], { unique: true }),
      outsideTransaction: { up: expect.any(Function), down: expect.any(Function) },
    })
  })

  it("requires a name for an element other than a column with an ordering, a quoted or repeated column, and a name longer than PostgreSQL keeps", () => {
    const reject = (columns: string[], include?: string[]) => {
      try {
        createIndex("form", columns, { include })
      } catch (error) {
        return (error as Error).message
      }
      return undefined
    }

    expect([
      reject(["(true)"]),
      reject(['id COLLATE "C"']),
      reject(["id\u00a0DESC"]),
      reject(["id de\u017fc"]),
      reject(['"Name"']),
      reject(["id"], ["label DESC"]),
      reject(["id", "id DESC"]),
      reject(["c".repeat(56)]),
    ]).toEqual([
      "Cannot name the index of table form on (true): (true) is not a lowercase column name with an optional ordering, so pass name",
      'Cannot name the index of table form on id COLLATE "C": id COLLATE "C" is not a lowercase column name with an optional ordering, so pass name',
      "Cannot name the index of table form on id\u00a0DESC: id\u00a0DESC is not a lowercase column name with an optional ordering, so pass name",
      "Cannot name the index of table form on id de\u017fc: id de\u017fc is not a lowercase column name with an optional ordering, so pass name",
      'Cannot name the index of table form on "Name": "Name" is not a lowercase column name with an optional ordering, so pass name',
      "Cannot name the index of table form on id, label DESC: label DESC is not a lowercase column name, so pass name",
      "Cannot name the index of table form on id, id DESC: column id repeats, so pass name",
      `Cannot name the index of table form on ${"c".repeat(56)}: form_${"c".repeat(56)}_idx is longer than 63 bytes, so pass a shorter name`,
    ])
  })

  it("rejects an index without columns", () => {
    expect(() => createIndex("form", [])).toThrow(
      "Cannot create an index of table form without columns",
    )
  })

  it("rejects a misspelled unique option", () => {
    expect(getThrownError(() => createIndex("form", ["id"], { uniqe: true } as never))).toEqual(
      new TypeError('createIndex has no option "uniqe"'),
    )
  })
})

describe("dropIndex", () => {
  it("drops an index of the name that createIndex gives it, and creates it again", () => {
    expect(dropIndex("form_field", ["form_id"], { where: "deleted_at IS NULL" })).toEqual({
      up: 'DROP INDEX "form_field_form_id_idx"',
      down: 'CREATE INDEX "form_field_form_id_idx" ON "form_field" (form_id) WHERE deleted_at IS NULL',
    })
  })

  it("adds changes outside a transaction with concurrently, keeping up and down", () => {
    expect(dropIndex("form_field", ["form_id"], { concurrently: true })).toEqual({
      ...dropIndex("form_field", ["form_id"]),
      outsideTransaction: { up: expect.any(Function), down: expect.any(Function) },
    })
  })
})

describe("renameIndex", () => {
  it("renames an index, and renames it back", () => {
    expect(renameIndex("form_slug_idx", "form_code_idx")).toEqual({
      up: 'ALTER INDEX "form_slug_idx" RENAME TO "form_code_idx"',
      down: 'ALTER INDEX "form_code_idx" RENAME TO "form_slug_idx"',
    })
  })
})

describe("createSingletonIndex", () => {
  it("creates a unique index of (true) named after its table, and drops it", () => {
    expect(createSingletonIndex("license")).toEqual({
      up: 'CREATE UNIQUE INDEX "license_singleton_idx" ON "license" ((true))',
      down: 'DROP INDEX "license_singleton_idx"',
    })
  })

  it("creates the index of its name", () => {
    expect(createSingletonIndex("license", { name: "license_one_row" }).up).toBe(
      'CREATE UNIQUE INDEX "license_one_row" ON "license" ((true))',
    )
  })

  it("requires a name when its own would be longer than PostgreSQL keeps", () => {
    const longest = "l".repeat(49)
    const tooLong = `${"l".repeat(48)}\u00e9`

    expect(createSingletonIndex(longest).up).toBe(
      `CREATE UNIQUE INDEX "${longest}_singleton_idx" ON "${longest}" ((true))`,
    )
    expect(() => createSingletonIndex(`${longest}l`)).toThrow(
      `Cannot name the singleton index of table ${longest}l: ${longest}l_singleton_idx is longer than 63 bytes, so pass name to createSingletonIndex`,
    )
    expect(() => createSingletonIndex(tooLong)).toThrow(
      `Cannot name the singleton index of table ${tooLong}: ${tooLong}_singleton_idx is longer than 63 bytes, so pass name to createSingletonIndex`,
    )
    expect(createSingletonIndex(`${longest}l`, { name: "license_one_row" }).up).toBe(
      `CREATE UNIQUE INDEX "license_one_row" ON "${longest}l" ((true))`,
    )
  })

  it("rejects concurrently, which only regular indexes support", () => {
    expect(
      getThrownError(() => createSingletonIndex("license", { concurrently: true } as never)),
    ).toEqual(new TypeError('createSingletonIndex has no option "concurrently"'))
  })
})

describe("dropSingletonIndex", () => {
  it("drops the index that createSingletonIndex creates, and creates it again", () => {
    expect(dropSingletonIndex("license", { name: "license_one_row" })).toEqual({
      up: 'DROP INDEX "license_one_row"',
      down: 'CREATE UNIQUE INDEX "license_one_row" ON "license" ((true))',
    })
  })
})

describePostgres("index helpers in PostgreSQL", ({ database, testTransaction }) => {
  const createFormField =
    "CREATE TABLE form_field (form_id integer, position integer, label text, deleted_at timestamptz)"

  it("createIndex creates an index of the name that PostgreSQL gives an index without a name, and its rollback drops it", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        createIndex("form_field", ["form_id", "position DESC"], {
          unique: true,
          include: ["label"],
          with: "fillfactor = 70",
          where: "deleted_at IS NULL",
        }),
        createFormField,
      ),
    )
    const named = await testTransaction(() =>
      applyStep(
        database,
        {
          up: "CREATE UNIQUE INDEX ON form_field (form_id, position DESC) INCLUDE (label) WITH (fillfactor = 70) WHERE deleted_at IS NULL",
          irreversible: true,
        },
        createFormField,
      ),
    )

    expect(result.up).toEqual(named.up)
    expect(result.up).toContain(
      `index CREATE UNIQUE INDEX form_field_form_id_position_label_idx ON migrations_helpers.form_field USING btree (form_id, "position" DESC) INCLUDE (label) WITH (fillfactor='70') WHERE (deleted_at IS NULL)`,
    )
    expect(result.down).toEqual(result.before)
  })

  it("createIndex creates an index when the method, elements, and storage parameters end with line comments", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        createIndex("form_field", ["form_id -- form", "position -- order"], {
          name: "form_field_idx",
          using: "btree -- default",
          include: ["label -- shown"],
          with: "fillfactor = 70 -- updated often",
          where: "deleted_at IS NULL",
        }),
        createFormField,
      ),
    )

    expect(result.up).toContain(
      `index CREATE INDEX form_field_idx ON migrations_helpers.form_field USING btree (form_id, "position") INCLUDE (label) WITH (fillfactor='70') WHERE (deleted_at IS NULL)`,
    )
  })

  it("dropIndex drops an index, and its rollback creates it again", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        dropIndex("form_field", ["form_id"], { using: "hash", with: "fillfactor = 70" }),
        `${createFormField}; CREATE INDEX ON form_field USING hash (form_id) WITH (fillfactor = 70)`,
      ),
    )

    expect(result.up).toEqual(result.before.filter(line => !line.startsWith("index ")))
    expect(result.down).toEqual(result.before)
  })

  it("renameIndex renames an index, and its rollback renames it back", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameIndex("form_slug_idx", "form_code_idx"),
        "CREATE TABLE form (code text); CREATE INDEX form_slug_idx ON form (code)",
      ),
    )

    expect(result.up).toEqual([
      "column form.code text",
      "index CREATE INDEX form_code_idx ON migrations_helpers.form USING btree (code)",
      "table form",
    ])
    expect(result.down).toEqual(result.before)
  })

  it("createSingletonIndex creates a unique index of (true), and its rollback drops it", async () => {
    const result = await testTransaction(() =>
      applyStep(database, createSingletonIndex("license"), "CREATE TABLE license (token text)"),
    )

    expect(result.up).toContain(
      "index CREATE UNIQUE INDEX license_singleton_idx ON migrations_helpers.license USING btree ((true))",
    )
    expect(result.down).toEqual(result.before)
  })

  it("createSingletonIndex rejects a second row", async () => {
    const insert = testTransaction(() =>
      inHelperSchema(database, async () => {
        await database.script("CREATE TABLE license (token text)")
        await runChange(database, createSingletonIndex("license").up)
        await database.script("INSERT INTO license (token) VALUES ('first'), ('second')")
      }),
    )

    await expect(insert).rejects.toThrow(
      'duplicate key value violates unique constraint "license_singleton_idx"',
    )
  })
})

describePooledPostgres(
  "index helpers outside a transaction",
  ({ database, recordStatements, notices }) => {
    const createFormField =
      "CREATE TABLE form_field (form_id integer, position integer, label text, deleted_at timestamptz)"
    // Values that fail a unique index of `form_id`.
    const createDuplicates = `${createFormField}; INSERT INTO form_field (form_id, position) VALUES (1, 1), (1, 2)`

    /** Runs `change` and returns the statements of its changes to the schema, without its reads of the catalog. */
    async function recordChanges(change: MigrationChange): Promise<string[]> {
      const statements = await recordStatements(() => runChange(database, change))
      return statements.filter(text => !text.includes("pg_catalog.to_regclass("))
    }

    it("createIndex with concurrently builds the index that up builds, and its rollback drops it", async () => {
      const step = createIndex("form_field", ["form_id", "position DESC"], {
        unique: true,
        include: ["label"],
        with: "fillfactor = 70",
        where: "deleted_at IS NULL",
        concurrently: true,
      })

      const result = await inHelperSession(database, async () => {
        await database.script(createFormField)
        const before = await describeHelperSchema(database)
        await runChange(database, step.up)
        const inside = await describeHelperSchema(database)
        await runChange(database, step.down!)
        const created = await recordChanges(step.outsideTransaction!.up!)
        const outside = await describeHelperSchema(database)
        const dropped = await recordChanges(step.outsideTransaction!.down!)
        return {
          before,
          inside,
          outside,
          after: await describeHelperSchema(database),
          created,
          dropped,
        }
      })

      expect(result.outside).toEqual(result.inside)
      expect(result.after).toEqual(result.before)
      expect([result.created, result.dropped]).toEqual([
        [
          'CREATE UNIQUE INDEX CONCURRENTLY "form_field_form_id_position_label_idx" ON "form_field" (form_id, position DESC) INCLUDE (label) WITH (fillfactor = 70) WHERE deleted_at IS NULL',
        ],
        ['DROP INDEX CONCURRENTLY "form_field_form_id_position_label_idx"'],
      ])
    })

    it("dropIndex with concurrently drops the index, and its rollback builds it again", async () => {
      const step = dropIndex("form_field", ["form_id"], {
        using: "hash",
        with: "fillfactor = 70",
        concurrently: true,
      })

      const result = await inHelperSession(database, async () => {
        await database.script(
          `${createFormField}; CREATE INDEX ON form_field USING hash (form_id) WITH (fillfactor = 70)`,
        )
        const before = await describeHelperSchema(database)
        const dropped = await recordChanges(step.outsideTransaction!.up!)
        const up = await describeHelperSchema(database)
        const created = await recordChanges(step.outsideTransaction!.down!)
        return { before, up, down: await describeHelperSchema(database), dropped, created }
      })

      expect(result.up).toEqual(result.before.filter(line => !line.startsWith("index ")))
      expect(result.down).toEqual(result.before)
      expect([result.dropped, result.created]).toEqual([
        ['DROP INDEX CONCURRENTLY "form_field_form_id_idx"'],
        [
          'CREATE INDEX CONCURRENTLY "form_field_form_id_idx" ON "form_field" USING hash (form_id) WITH (fillfactor = 70)',
        ],
      ])
    })

    // Rails with `if_not_exists: true` passed on the index that a failed build left not valid: https://github.com/rails/rails/issues/52583
    it("createIndex with concurrently builds again the index that a failed build left not valid", async () => {
      const step = createIndex("form_field", ["form_id"], { unique: true, concurrently: true })

      const result = await inHelperSession(database, async () => {
        await database.script(createDuplicates)
        const failure = await runChange(database, step.outsideTransaction!.up!).catch(
          (error: unknown) => error,
        )
        const failed = await listValidity(database, "form_field_form_id_idx")
        await database.script("DELETE FROM form_field WHERE position = 2")
        const changes = await recordChanges(step.outsideTransaction!.up!)
        return {
          failure,
          failed,
          changes,
          built: await listValidity(database, "form_field_form_id_idx"),
        }
      })

      expect(result.failure).toMatchObject({ code: "23505" })
      expect(result.failed).toEqual([false])
      expect(result.changes).toEqual([
        'DROP INDEX CONCURRENTLY "form_field_form_id_idx"',
        'CREATE UNIQUE INDEX CONCURRENTLY "form_field_form_id_idx" ON "form_field" (form_id)',
      ])
      expect(result.built).toEqual([true])
    })

    it("createIndex with concurrently drops on rollback the index that a failed build left not valid", async () => {
      const step = createIndex("form_field", ["form_id"], { unique: true, concurrently: true })

      const result = await inHelperSession(database, async () => {
        await database.script(createDuplicates)
        await runChange(database, step.outsideTransaction!.up!).catch(() => {})
        const failed = await listValidity(database, "form_field_form_id_idx")
        const changes = [
          await recordChanges(step.outsideTransaction!.down!),
          await recordChanges(step.outsideTransaction!.down!),
        ]
        return { failed, changes, dropped: await listValidity(database, "form_field_form_id_idx") }
      })

      expect(result.failed).toEqual([false])
      expect(result.changes).toEqual([['DROP INDEX CONCURRENTLY "form_field_form_id_idx"'], []])
      expect(result.dropped).toEqual([])
    })

    it("createIndex with concurrently counts a valid index of its name as built, and its rollback does nothing without the index, sending no notices", async () => {
      const step = createIndex("form_field", ["form_id"], { concurrently: true })
      const noticesBefore = notices.length

      const changes = await inHelperSession(database, async () => {
        await database.script(createFormField)
        await runChange(database, step.outsideTransaction!.up!)
        return [
          await recordChanges(step.outsideTransaction!.up!),
          await recordChanges(step.outsideTransaction!.down!),
          await recordChanges(step.outsideTransaction!.down!),
        ]
      })

      expect(changes).toEqual([[], ['DROP INDEX CONCURRENTLY "form_field_form_id_idx"'], []])
      expect(notices.slice(noticesBefore)).toEqual([])
    })

    it("createIndex and dropIndex with concurrently reject a name that finds an index of another table, also in an earlier schema of the search path, changing nothing", async () => {
      const step = createIndex("form_field", ["form_id"], { concurrently: true })
      const message =
        "Index name form_field_form_id_idx finds a relation other than an index of table form_field through the search path"

      const result = await inHelperSession(database, async () => {
        // `DROP INDEX form_field_form_id_idx` finds the index of form, in the first schema of the search path.
        await database.script(`
            CREATE TABLE migrations_helpers_shared.form_field (form_id integer);
            CREATE TABLE form (id integer);
            CREATE INDEX form_field_form_id_idx ON form (id);
          `)
        const buildFailure = await runChange(database, step.outsideTransaction!.up!).catch(
          (error: unknown) => error,
        )
        const built = await listIndexTables(database)
        await database.script(
          "CREATE INDEX form_field_form_id_idx ON migrations_helpers_shared.form_field (form_id)",
        )
        const dropFailure = await runChange(database, step.outsideTransaction!.down!).catch(
          (error: unknown) => error,
        )
        return { buildFailure, built, dropFailure, dropped: await listIndexTables(database) }
      }, ["migrations_helpers_shared"])

      expect(result.buildFailure).toMatchObject({ message })
      expect(result.built).toEqual(["migrations_helpers.form"])
      expect(result.dropFailure).toMatchObject({ message })
      expect(result.dropped).toEqual([
        "migrations_helpers.form",
        "migrations_helpers_shared.form_field",
      ])
    })

    it("createIndex and dropIndex with concurrently reject a partitioned table without changing it", async () => {
      const createJob = `
        CREATE TABLE job (run_at timestamptz) PARTITION BY RANGE (run_at);
        CREATE TABLE job_2026 PARTITION OF job FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')
      `

      const result = await inHelperSession(database, async () => {
        await database.script(createJob)
        const before = await describeHelperSchema(database)
        const createFailure = await runChange(
          database,
          createIndex("job", ["run_at"], { concurrently: true }).outsideTransaction!.up!,
        ).catch((error: unknown) => error)
        const created = await describeHelperSchema(database)
        await database.script("CREATE INDEX ON job (run_at)")
        const indexed = await describeHelperSchema(database)
        const dropFailure = await runChange(
          database,
          dropIndex("job", ["run_at"], { concurrently: true }).outsideTransaction!.up!,
        ).catch((error: unknown) => error)
        const dropped = await describeHelperSchema(database)
        return { before, createFailure, created, indexed, dropFailure, dropped }
      })

      expect(result.createFailure).toMatchObject({
        message: 'cannot create index on partitioned table "job" concurrently',
      })
      expect(result.created).toEqual(result.before)
      expect(result.dropFailure).toMatchObject({
        message: 'cannot drop partitioned index "job_run_at_idx" concurrently',
      })
      expect(result.dropped).toEqual(result.indexed)
    })
  },
)

/** Lists the tables of the indexes named `form_field_form_id_idx`, qualified with their schemas. */
async function listIndexTables(database: Database): Promise<string[]> {
  return await database.query`
    SELECT schemaname || '.' || tablename FROM pg_indexes
    WHERE indexname = 'form_field_form_id_idx' ORDER BY 1
  `.pluck(t.text)
}

/** Lists whether each index of `name` in schema `migrations_helpers` is valid. */
async function listValidity(database: Database, name: string): Promise<boolean[]> {
  return await database.query`
    SELECT indisvalid FROM pg_index JOIN pg_class ON pg_class.oid = indexrelid
    WHERE relname = ${name} AND relnamespace = 'migrations_helpers'::regnamespace
  `.pluck(t.boolean)
}
