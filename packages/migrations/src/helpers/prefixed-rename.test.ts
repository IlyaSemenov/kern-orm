import { expect, it } from "bun:test"

import { serverVersion } from "@kern-orm/test-harness/postgres"
import * as t from "kern-db/types"

import { describePostgres } from "../../testing/postgres"
import { runChange } from "../migration"

import { combineSteps } from "./step"
import { renameTable } from "./tables"
import { applyStep, inHelperSchema } from "./testing"

describePostgres("renameTable with renamePrefixed", ({ database, testTransaction }) => {
  it("renames a table with its constraints, indexes, sequences, and statistics, and renames them back on rollback", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        `
          CREATE TABLE owner (id integer PRIMARY KEY);
          CREATE TABLE config (
            id serial PRIMARY KEY,
            position integer GENERATED ALWAYS AS IDENTITY,
            owner_id integer REFERENCES owner,
            slug text UNIQUE,
            free_gb integer CHECK (free_gb > 0),
            EXCLUDE USING btree (free_gb WITH =)
          );
          CREATE UNIQUE INDEX config_singleton_idx ON config ((true));
          CREATE STATISTICS ON owner_id, slug FROM config;
        `,
      ),
    )

    // PostgreSQL starts each of these names with the name of the table, so the structure becomes that of the same table created under the new name.
    expect(result.up).toEqual(
      result.before.map(definition => definition.replaceAll("config", "storage_config")).sort(),
    )
    expect(result.down).toEqual(result.before)
  })

  it.skipIf(serverVersion < 18)("renames NOT NULL constraints", async () => {
    const names = await testTransaction(() =>
      collectNotNullNames("CREATE TABLE config (id integer NOT NULL)"),
    )

    expect(names).toEqual({
      before: ["config.config_id_not_null"],
      up: ["storage_config.storage_config_id_not_null"],
      down: ["config.config_id_not_null"],
    })
  })

  it("keeps the names without the prefix, of triggers, and of the objects of other tables", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        `
          CREATE TABLE config (id integer CONSTRAINT positive_id CHECK (id > 0), slug text);
          CREATE INDEX configuration_idx ON config (slug);
          CREATE TRIGGER config_unchanged BEFORE UPDATE ON config FOR EACH ROW EXECUTE FUNCTION suppress_redundant_updates_trigger();
          CREATE TABLE config_history (id integer CONSTRAINT config_history_id_check CHECK (id > 0));
        `,
      ),
    )

    expect(result.up).toEqual([
      "column config_history.id integer",
      "column storage_config.id integer",
      "column storage_config.slug text",
      "constraint config_history.config_history_id_check CHECK ((id > 0))",
      "constraint storage_config.positive_id CHECK ((id > 0))",
      "index CREATE INDEX configuration_idx ON migrations_helpers.storage_config USING btree (slug)",
      "table config_history",
      "table storage_config",
      "trigger CREATE TRIGGER config_unchanged BEFORE UPDATE ON migrations_helpers.storage_config FOR EACH ROW EXECUTE FUNCTION suppress_redundant_updates_trigger()",
    ])
    expect(result.down).toEqual(result.before)
  })

  it("renames a unique index that a foreign key of another table references", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        `
          CREATE TABLE config (slug text);
          CREATE UNIQUE INDEX config_slug_idx ON config (slug);
          CREATE TABLE volume (slug text REFERENCES config (slug));
        `,
      ),
    )

    expect(result.up).toContain(
      "index CREATE UNIQUE INDEX storage_config_slug_idx ON migrations_helpers.storage_config USING btree (slug)",
    )
    expect(result.up).toContain(
      "constraint volume.volume_slug_fkey FOREIGN KEY (slug) REFERENCES storage_config(slug)",
    )
    expect(result.down).toEqual(result.before)
  })

  it("renames a table and its objects when their names need quotes", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable(`Con"fig's`, "100% $$ Config", { renamePrefixed: true }),
        `
          CREATE TABLE "Con""fig's" ("Id" serial PRIMARY KEY);
          CREATE INDEX "Con""fig's_Id_idx" ON "Con""fig's" ("Id");
        `,
      ),
    )

    expect(result.up).toEqual([
      `column 100% $$ Config.Id integer NOT NULL DEFAULT nextval('"100% $$ Config_Id_seq"'::regclass)`,
      'constraint 100% $$ Config.100% $$ Config_pkey PRIMARY KEY ("Id")',
      'index CREATE INDEX "100% $$ Config_Id_idx" ON migrations_helpers."100% $$ Config" USING btree ("Id")',
      'index CREATE UNIQUE INDEX "100% $$ Config_pkey" ON migrations_helpers."100% $$ Config" USING btree ("Id")',
      "sequence 100% $$ Config_Id_seq AS integer START 1 INCREMENT 1 MINVALUE 1 MAXVALUE 2147483647 CACHE 1 OWNED BY 100% $$ Config.Id",
      "table 100% $$ Config",
    ])
    expect(result.down).toEqual(result.before)
  })

  it("renames objects whose new names are the old names of other objects", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "config_storage", { renamePrefixed: true }),
        "CREATE TABLE config (gb integer CHECK (gb > 1), storage_gb integer CHECK (storage_gb > 2))",
      ),
    )

    expect(result.up).toEqual([
      "column config_storage.gb integer",
      "column config_storage.storage_gb integer",
      "constraint config_storage.config_storage_gb_check CHECK ((gb > 1))",
      "constraint config_storage.config_storage_storage_gb_check CHECK ((storage_gb > 2))",
      "table config_storage",
    ])
    expect(result.down).toEqual(result.before)
  })

  it("renames an index to the old name of the table", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config_idx", "config", { renamePrefixed: true }),
        "CREATE TABLE config_idx (id integer); CREATE INDEX config_idx_idx ON config_idx (id)",
      ),
    )

    expect(result.up).toEqual([
      "column config.id integer",
      "index CREATE INDEX config_idx ON migrations_helpers.config USING btree (id)",
      "table config",
    ])
    expect(result.down).toEqual(result.before)
  })

  it("renames a table in a step combined with others", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        combineSteps(
          renameTable("config", "storage_config", { renamePrefixed: true }),
          renameTable("volume", "config", { renamePrefixed: true }),
        ),
        "CREATE TABLE config (id integer PRIMARY KEY); CREATE TABLE volume (id integer PRIMARY KEY)",
      ),
    )

    expect(result.up.filter(definition => definition.startsWith("constraint"))).toEqual([
      "constraint config.config_pkey PRIMARY KEY (id)",
      "constraint storage_config.storage_config_pkey PRIMARY KEY (id)",
    ])
    expect(result.down).toEqual(result.before)
  })

  it("renames a CHECK constraint also in the inheriting tables, and keeps one that the table inherits", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        `
          CREATE TABLE base (id integer CONSTRAINT config_id_check CHECK (id > 0));
          CREATE TABLE config (free_gb integer CHECK (free_gb > 0)) INHERITS (base);
          CREATE TABLE archive () INHERITS (config);
        `,
      ),
    )

    expect(result.up.filter(definition => definition.startsWith("constraint"))).toEqual([
      "constraint archive.config_id_check CHECK ((id > 0))",
      "constraint archive.storage_config_free_gb_check CHECK ((free_gb > 0))",
      "constraint base.config_id_check CHECK ((id > 0))",
      "constraint storage_config.config_id_check CHECK ((id > 0))",
      "constraint storage_config.storage_config_free_gb_check CHECK ((free_gb > 0))",
    ])
    expect(result.down).toEqual(result.before)
  })

  it("renames a foreign key that references a partitioned table", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        `
          CREATE TABLE volume (id integer PRIMARY KEY) PARTITION BY RANGE (id);
          CREATE TABLE volume_1 PARTITION OF volume FOR VALUES FROM (0) TO (10);
          CREATE TABLE volume_2 PARTITION OF volume FOR VALUES FROM (10) TO (20);
          CREATE TABLE config (volume_id integer REFERENCES volume);
        `,
      ),
    )

    // PostgreSQL also keeps a constraint of the table for each partition that the key references.
    expect(
      result.before.filter(definition => definition.includes("config_volume_id_fkey")),
    ).toHaveLength(3)
    expect(result.up).toEqual(
      result.before.map(definition => definition.replaceAll("config", "storage_config")).sort(),
    )
    expect(result.down).toEqual(result.before)
  })

  // PostgreSQL renames a NOT NULL constraint of a partitioned table in its partitions by name, and fails for a partition with another name.
  it.skipIf(serverVersion < 18)(
    "renames a partitioned table, keeping the names of its NOT NULL constraints",
    async () => {
      const names = await testTransaction(() =>
        collectNotNullNames(
          `
            CREATE TABLE config (id integer NOT NULL) PARTITION BY RANGE (id);
            CREATE TABLE archive (id integer NOT NULL);
            ALTER TABLE config ATTACH PARTITION archive FOR VALUES FROM (0) TO (10);
          `,
        ),
      )

      expect(names).toEqual({
        before: ["archive.archive_id_not_null", "config.config_id_not_null"],
        up: ["archive.archive_id_not_null", "storage_config.config_id_not_null"],
        down: ["archive.archive_id_not_null", "config.config_id_not_null"],
      })
    },
  )

  it("fails for an object that already has the new prefix, which rollback would rename too", async () => {
    const applied = testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        "CREATE TABLE config (id integer); CREATE INDEX storage_config_id_idx ON config (id)",
      ),
    )

    await expect(applied).rejects.toThrow(
      "Cannot rename table config to storage_config with renamePrefixed: the name of its index storage_config_id_idx already starts with storage_config_, so undoing the rename would change it too; rename the table without renamePrefixed, and its objects in steps of their own",
    )
  })

  it.skipIf(serverVersion < 18)(
    "fails for a NOT NULL constraint that already has the new prefix",
    async () => {
      const applied = testTransaction(() =>
        collectNotNullNames(
          "CREATE TABLE config (id integer CONSTRAINT storage_config_id_not_null NOT NULL)",
        ),
      )

      await expect(applied).rejects.toThrow(
        "the name of its constraint storage_config_id_not_null already starts with storage_config_",
      )
    },
  )

  it("renames an object to a name of 63 bytes", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        `CREATE TABLE config (id integer CONSTRAINT config_${"я".repeat(24)} CHECK (id > 0))`,
      ),
    )

    expect(result.up).toContain(
      `constraint storage_config.storage_config_${"я".repeat(24)} CHECK ((id > 0))`,
    )
    expect(result.down).toEqual(result.before)
  })

  it("fails for a new name that PostgreSQL would truncate", async () => {
    // The new name has 40 characters, which take 65 bytes.
    const column = "я".repeat(25)
    const applied = testTransaction(() =>
      applyStep(
        database,
        renameTable("config", "storage_config", { renamePrefixed: true }),
        `CREATE TABLE config (id integer CONSTRAINT config_${column} CHECK (id > 0))`,
      ),
    )

    await expect(applied).rejects.toThrow(
      `Cannot rename constraint config_${column} to storage_config_${column}: the name is longer than 63 bytes; rename the table without renamePrefixed, and its objects in steps of their own`,
    )
  })

  it("fails for a table that only a later schema of the search path has", async () => {
    const applied = testTransaction(() =>
      inHelperSchema(database, async () => {
        await database.script("CREATE SCHEMA shared; CREATE TABLE shared.config (id integer)")
        await database.transaction(
          () =>
            runChange(
              database,
              renameTable("config", "storage_config", { renamePrefixed: true }).up,
            ),
          { searchPath: ["migrations_helpers", "shared"] },
        )
      }),
    )

    await expect(applied).rejects.toThrow('relation "migrations_helpers.config" does not exist')
  })

  /** Runs `setup` and then the rename of table `config` to `storage_config` and its rollback, and gives the names of the `NOT NULL` constraints, which `describeHelperSchema` leaves out, before, between, and after them. */
  async function collectNotNullNames(setup: string) {
    const step = renameTable("config", "storage_config", { renamePrefixed: true })
    const readNames = () =>
      database.query`
        SELECT con.conrelid::regclass || '.' || con.conname
        FROM pg_constraint AS con
        WHERE con.contype = 'n' AND con.connamespace = current_schema()::regnamespace
        ORDER BY 1
      `.pluck(t.text)
    return await inHelperSchema(database, async () => {
      await database.script(setup)
      const before = await readNames()
      await runChange(database, step.up)
      const up = await readNames()
      await runChange(database, step.down!)
      return { before, up, down: await readNames() }
    })
  }
})
