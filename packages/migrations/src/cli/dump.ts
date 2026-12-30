// Conversion of a dump of `pg_dump` into the SQL of a migration, for `new --from-dump`: contributing/decisions/migrations/migrator-scope.md.

/** Quoted text of SQL: a dollar-quoted string, such as the body of a function, a name in double quotes, or a string, whose cast to an OID type of names, such as `'public.form_id_seq'::regclass`, tells that its content is a name to convert. */
const quotedPattern =
  /(?<dollar>\$\w*\$)[\s\S]*?\k<dollar>|"(?:[^"]|"")*"|'(?:[^']|'')*'(?<nameCast>::reg[a-z]+)?/

/** Start of a statement or a command that `pg_dump` writes only with other options than those that the conversion supports: `--clean`, `--create`, or without `--schema-only`. */
const rejectedPattern =
  /^(?<rejected>DROP|COPY|INSERT INTO|SELECT pg_catalog\.setval|\\connect)(?![\w.])/

/** Lines that a migration must not run: comments of the dump, settings of the session, and the commands of `psql` `\restrict` and `\unrestrict`. */
const sessionPattern =
  /^(?:--|SET |SELECT pg_catalog\.set_config\(|\\restrict |\\unrestrict )[^\n]*[\r\n]*/

/**
 * Decodes the file of a plain-text dump, throwing for the custom format of `pg_dump` and for another encoding than UTF-8.
 *
 * `pg_dump` writes the encoding of the database by default, and decoding another one than UTF-8 would silently replace its letters.
 */
export function decodeDump(file: Uint8Array): string {
  if (new TextDecoder().decode(file.subarray(0, 5)) === "PGDMP") {
    throw new Error("The dump is not plain text: run pg_dump without --format")
  }
  const encodingMessage = "The dump is not in UTF-8: run pg_dump with --encoding=UTF8"
  let dump: string
  try {
    dump = new TextDecoder("utf-8", { fatal: true }).decode(file)
  } catch (error) {
    throw new Error(encodingMessage, { cause: error })
  }
  // The bytes of another encoding may be valid UTF-8 too, so the first setting, which `pg_dump` writes before any object, decides.
  const encoding = /^SET client_encoding = '([^']*)';/m.exec(dump)?.[1]
  if (encoding !== undefined && encoding !== "UTF8") {
    throw new Error(encodingMessage)
  }
  return dump
}

/**
 * Converts `dump`, a plain-text dump of PostgreSQL schema `schemaName` that `pg_dump --schema-only` wrote, into SQL of a migration, whose names resolve by the search path.
 *
 * It removes the settings of the session, the creation of the schema, and the schema from names, also from those that a string gives to an OID type, such as `nextval('public.form_id_seq'::regclass)`.
 * It keeps other strings as they are, including the bodies of functions, whose text the check of `adoptOrCreate` compares, and the names of other schemas.
 * It takes a table alias named as the schema for the schema.
 *
 * It throws for a dump with rows, or with commands that drop objects or connect to a database, and for a dump that creates another schema or has no objects of the schema.
 */
export function convertDump(dump: string, schemaName: string): string {
  const name = escapeRegExp(schemaName)
  // `pg_dump` quotes only the names that need it, such as `"tenant-acme"` or `"user"`.
  const schema = `(?:"${escapeRegExp(schemaName.replaceAll('"', '""'))}"|${name})`
  const qualifier = `(?<![\\w.])${schema}\\.`
  // The order matters: the qualifier may be a name in double quotes, and a comment of the schema ends after its string.
  const pattern = new RegExp(
    [
      `(?<qualifier>${qualifier})`,
      `^CREATE SCHEMA ${schema};[\\r\\n]*`,
      "^CREATE SCHEMA (?<otherSchema>.+);",
      `^COMMENT ON SCHEMA ${schema} IS '(?:[^']|'')*';[\\r\\n]*`,
      sessionPattern.source,
      rejectedPattern.source,
      `(?<quoted>${quotedPattern.source})`,
    ].join("|"),
    "gm",
  )
  const qualifierPattern = new RegExp(qualifier, "g")
  let hasObjects = false
  const sql = dump.replace(pattern, (match: string, ...args: unknown[]) => {
    const groups = args.at(-1) as Record<string, string | undefined>
    if (groups["rejected"] !== undefined) {
      throw new Error(
        `The dump has ${groups["rejected"]}: run pg_dump with --schema-only, and without --clean and --create`,
      )
    }
    if (groups["otherSchema"] !== undefined) {
      throw new Error(
        `The dump creates schema ${groups["otherSchema"]} rather than only ${schemaName}: run pg_dump with --schema for one schema, and pass its name to new with --schema`,
      )
    }
    if (groups["nameCast"] !== undefined) {
      return match.replace(qualifierPattern, "")
    }
    if (groups["quoted"] !== undefined) {
      return match
    }
    hasObjects ||= groups["qualifier"] !== undefined
    return ""
  })
  if (!hasObjects) {
    throw new Error(
      `The dump has no objects of schema ${schemaName}: pass the schema of the dump with --schema`,
    )
  }
  // `pg_dump` creates functions before the tables that they read.
  // `SET LOCAL` lasts until the transaction ends, so the setting is restored for the later migrations.
  return `SET LOCAL check_function_bodies = off;

${sql.trim()}

SET LOCAL check_function_bodies = on;
`
}

/** Escapes `text` for a regular expression that matches it literally. */
function escapeRegExp(text: string): string {
  return text.replaceAll(/[\\^$.*+?()[\]{}|]/g, "\\$&")
}
