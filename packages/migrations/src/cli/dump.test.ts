import { describe, expect, it } from "bun:test"
import { readFile } from "node:fs/promises"

import * as t from "kern-db/types"

import { describePostgres } from "../../testing/postgres"
import { adoptOrCreate } from "../helpers/adopt-or-create"
import { createExtension } from "../helpers/extensions"
import { defineMigrations } from "../history"
import { migrate } from "../migrate"

import { convertDump, decodeDump } from "./dump"

/** Reads a file of `packages/migrations/testing/`. */
const readTestingFile = (name: string) =>
  readFile(new URL(`../../testing/${name}`, import.meta.url), "utf8")

/** Converts `dump` of schema `schemaName` and returns the SQL between the statements that set `check_function_bodies`. */
function convert(dump: string, schemaName = "public"): string {
  const sql = convertDump(dump, schemaName)
  const start = "SET LOCAL check_function_bodies = off;\n\n"
  const end = "\n\nSET LOCAL check_function_bodies = on;\n"
  expect(sql).toStartWith(start)
  expect(sql).toEndWith(end)
  return sql.slice(start.length, -end.length)
}

describe("decodeDump", () => {
  it("decodes UTF-8", () => {
    expect(decodeDump(new TextEncoder().encode("SET client_encoding = 'UTF8';\n-- café"))).toBe(
      "SET client_encoding = 'UTF8';\n-- café",
    )
  })

  it("rejects another encoding, whose letters it would lose", () => {
    expect(() => decodeDump(Buffer.from("-- café", "latin1"))).toThrow(
      "The dump is not in UTF-8: run pg_dump with --encoding=UTF8",
    )
  })

  it("rejects another encoding whose bytes are also valid UTF-8", () => {
    // The bytes of "Рё" in WIN1251 are "и" in UTF-8.
    const dump = "SET client_encoding = 'WIN1251';\n-- и"

    expect(() => decodeDump(new TextEncoder().encode(dump))).toThrow(
      "The dump is not in UTF-8: run pg_dump with --encoding=UTF8",
    )
  })

  it("rejects the custom format", () => {
    expect(() => decodeDump(Buffer.from("PGDMP\u0001\u00ff", "latin1"))).toThrow(
      "The dump is not plain text: run pg_dump without --format",
    )
  })
})

describe("convertDump", () => {
  it("removes the schema from names", () => {
    expect(
      convert(`CREATE TABLE public.form (
    status public.form_status DEFAULT 'draft'::public.form_status NOT NULL
);
CREATE INDEX form_name_idx ON public.form USING btree (name) WHERE (name OPERATOR(public.<>) ''::public.citext);`),
    ).toBe(`CREATE TABLE form (
    status form_status DEFAULT 'draft'::form_status NOT NULL
);
CREATE INDEX form_name_idx ON form USING btree (name) WHERE (name OPERATOR(<>) ''::citext);`)
  })

  it("removes the schema from the names that a string gives to an OID type", () => {
    expect(
      convert(`ALTER TABLE ONLY public.form ALTER COLUMN id SET DEFAULT nextval('public.form_id_seq'::regclass);
ALTER TABLE ONLY public.form ALTER COLUMN type SET DEFAULT 'public.form_status'::regtype;`),
    ).toBe(`ALTER TABLE ONLY form ALTER COLUMN id SET DEFAULT nextval('form_id_seq'::regclass);
ALTER TABLE ONLY form ALTER COLUMN type SET DEFAULT 'form_status'::regtype;`)
  })

  it("removes a schema whose name needs quotes", () => {
    expect(
      convert(
        `CREATE SCHEMA "tenant-acme";
CREATE TABLE "tenant-acme".form (id integer DEFAULT nextval('"tenant-acme".form_id_seq'::regclass));`,
        "tenant-acme",
      ),
    ).toBe("CREATE TABLE form (id integer DEFAULT nextval('form_id_seq'::regclass));")
  })

  it("keeps the names of other schemas", () => {
    const sql = "(name extensions.citext, owner not_public.owner)"

    expect(convert(`CREATE TABLE public.form ${sql};`)).toBe(`CREATE TABLE form ${sql};`)
  })

  it.each([
    [
      "the body of a function",
      "CREATE FUNCTION f() AS $_$\nSET x = 1;\n\n\n-- public.form $$\n$_$;",
    ],
    ["a string", "COMMENT ON TABLE t IS 'public.form isn''t\nSET x = 1;\n-- $$ public.form';"],
    ["a name in double quotes", `COMMENT ON COLUMN t."public.it's" IS 'public.form';`],
  ])("keeps the text of %s", (_, sql) => {
    expect(convert(`CREATE TABLE public.form ();\n${sql}`)).toBe(`CREATE TABLE form ();\n${sql}`)
  })

  it("removes the settings of the session, the commands of psql, comments, and the creation of the schema with its comment", () => {
    expect(
      convert(`--
-- PostgreSQL database dump
--

\\restrict abc

SET statement_timeout = 0;
SELECT pg_catalog.set_config('search_path', '', false);

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;

COMMENT ON SCHEMA public IS 'It''s of
two lines; public.';

SET default_tablespace = '';

CREATE TABLE public.form ();

\\unrestrict abc
`),
    ).toBe("CREATE TABLE form ();")
  })

  it("converts a dump whose line endings are CRLF, such as of Windows", () => {
    expect(
      convert(
        "SET row_security = off;\r\n\r\nCREATE SCHEMA public;\r\n\r\nCREATE TABLE public.form ();\r\n",
      ),
    ).toBe("CREATE TABLE form ();")
  })

  it.each([
    ["DROP", "DROP TABLE IF EXISTS public.form;"],
    ["COPY", "COPY public.form (id) FROM stdin;"],
    ["INSERT INTO", "INSERT INTO public.form VALUES (1);"],
    ["SELECT pg_catalog.setval", "SELECT pg_catalog.setval('public.form_id_seq', 1, true);"],
    ["\\connect", "\\connect app"],
  ])("rejects a dump with %s", (command, line) => {
    expect(() => convertDump(`CREATE TABLE public.form ();\n${line}\n`, "public")).toThrow(
      `The dump has ${command}: run pg_dump with --schema-only, and without --clean and --create`,
    )
  })

  it("rejects a dump of another schema, also when it uses an extension of the schema", () => {
    const dump = "CREATE SCHEMA app;\nCREATE TABLE app.form (name public.citext);"

    expect(() => convertDump(dump, "public")).toThrow(
      "The dump creates schema app rather than only public: run pg_dump with --schema for one schema, and pass its name to new with --schema",
    )
    expect(convert(dump, "app")).toBe("CREATE TABLE form (name public.citext);")
  })

  it("rejects a dump without objects of the schema", () => {
    expect(() => convertDump("CREATE TABLE app.form ();", "public")).toThrow(
      "The dump has no objects of schema public: pass the schema of the dump with --schema",
    )
  })
})

describePostgres("convertDump of a dump of pg_dump", ({ database, testTransaction }) => {
  const schemaName = "migrations_dump"

  /** History whose first migration runs the converted dump, or adopts a schema that has the table of a previous migrator. */
  async function createHistory() {
    return defineMigrations({
      "0001_create_schema": adoptOrCreate({
        migration: [
          createExtension("citext"),
          { up: convertDump(await readTestingFile("form-dump.sql"), "public"), irreversible: true },
        ],
        adopt: {
          when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
          up: "DROP TABLE knex_migrations",
        },
      }),
      "0002_add_form_owner": { up: "ALTER TABLE form ADD COLUMN owner text", down: null },
    })
  }

  it("creates a schema whose functions and triggers work", async () => {
    const history = await createHistory()

    const result = await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      return await database.transaction(
        async () => {
          await database.script(
            "INSERT INTO form (name) VALUES ('Survey'); INSERT INTO submission (form_id) VALUES (1)",
          )
          return await database.query`SELECT submission_count, count_forms() AS forms, count_drafts() AS drafts, current_setting('check_function_bodies') AS check FROM form WHERE name = 'SURVEY'`.select(
            { submission_count: t.integer, forms: t.integer, drafts: t.integer, check: t.text },
          )
        },
        { searchPath: [schemaName] },
      )
    })

    expect(result).toEqual([{ submission_count: 1, forms: 1, drafts: 1, check: "on" }])
  })

  it("adopts the schema that was dumped", async () => {
    const history = await createHistory()
    const script = await readTestingFile("form-schema.sql")

    const keys = await testTransaction(async () => {
      await database.script(`CREATE SCHEMA ${schemaName}`)
      await database.transaction(
        () =>
          database.script(
            `CREATE EXTENSION IF NOT EXISTS citext; ${script}; CREATE TABLE knex_migrations ()`,
          ),
        { searchPath: [schemaName] },
      )
      return await migrate(database, history, { schemaName })
    })

    expect(keys).toEqual(["0001_create_schema", "0002_add_form_owner"])
  })
})
