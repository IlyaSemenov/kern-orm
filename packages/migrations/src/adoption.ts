// Adoption of an existing schema, such as one that another migrator built, instead of running the migration that would build it.

import type { Database } from "kern-db"

import { getErrorMessage, MigrationError, nameMigration } from "./error"
import type { MigrationStep, SchemaAdoption } from "./migration"
import { runChange, toMigrationDatabase } from "./migration"
import type { ResolvedTarget, TargetVersions } from "./target"
import { createMigrationSearchPath } from "./target"
import type { StructureObject } from "./verification/structure"
import { describeComparableSchema } from "./verification/structure"
import {
  diffStructures,
  formatStructureDifferences,
  isAcceptedDifference,
  StructureMismatchError,
} from "./verification/structure-check"
import { createTemporarySchemaName, runInTemporarySchema } from "./verification/temporary-schema"

/**
 * Adopts the target schema when `adopt.when` returns `true`, so that migration `key` only needs recording.
 *
 * It evaluates `adopt.require`, runs `adopt.up`, and, unless `adopt.checkStructure` is `false`, checks that the schema has the structure that `steps` of the migration build.
 *
 * It returns `false`, so that the migration runs its steps, when `adopt.when` does, and for a target that had the table of versions before the call, as `versions` tell, such as after a rollback of every migration.
 * It rejects with a `MigrationError` when `adopt.require` returns `false`, and for differences that `acceptDifference` does not accept, listing them.
 * An error of `adopt.when`, `adopt.require`, `adopt.up`, or the check itself is a `MigrationError` too.
 */
export async function adoptSchema(
  target: ResolvedTarget,
  versions: TargetVersions,
  key: string | undefined,
  steps: readonly MigrationStep[],
  adopt: SchemaAdoption,
): Promise<boolean> {
  // A rollback may have dropped the objects of the steps and kept those that `when` looks for.
  if (versions.tableExists) {
    return false
  }
  const database = toMigrationDatabase(target.database)
  try {
    if (!(await evaluateCondition(target, "when", adopt.when))) {
      return false
    }
    // Before `up`, which may drop the tables that `require` reads.
    if (
      adopt.require !== undefined &&
      !(await evaluateCondition(target, "require", adopt.require))
    ) {
      throw new Error(
        "adopt.require returned false: check that the previous migrator applied its last migration",
      )
    }
    if (adopt.up !== undefined) {
      await runChange(database, adopt.up)
    }
    if (adopt.checkStructure !== false) {
      await checkAdoptedStructure(target, steps, adopt.acceptDifference)
    }
    return true
  } catch (error) {
    const isStepError = error instanceof StepError
    const cause = isStepError ? error.cause : error
    const context = isStepError ? "a step failed in the temporary schema: " : ""
    throw new MigrationError(
      `${nameMigration(key, true)} cannot adopt schema ${target.schemaName}: ${context}${getErrorMessage(cause)}`,
      { key, step: 1, direction: "up", cause },
    )
  }
}

/** Error of the steps in the temporary schema, with the original error in `cause`. */
class StepError extends Error {}

/** OID of the type `boolean`. */
const booleanType = 16

/**
 * Returns the boolean that `condition`, which is `adopt.when` or `adopt.require` as `name` tells, gives for the target, throwing `TypeError` for another result.
 *
 * Its search path leaves out the later schemas of the history: a table of a previous migrator there, such as in `public`, may belong to another tenant.
 */
async function evaluateCondition(
  target: ResolvedTarget,
  name: "when" | "require",
  condition: SchemaAdoption["when"],
): Promise<boolean> {
  return await target.database.transaction(
    async () => {
      const database = toMigrationDatabase(target.database)
      if (typeof condition === "string") {
        const { columns, rows } = await database.execute({ text: condition, parameters: [] })
        const value = rows[0]?.[0]
        if (
          columns.length !== 1 ||
          columns[0]!.type !== booleanType ||
          rows.length !== 1 ||
          typeof value !== "string"
        ) {
          throw new TypeError(`The query of adopt.${name} must return one boolean`)
        }
        return value === "t"
      }
      const result: unknown = await condition(database)
      if (typeof result !== "boolean") {
        throw new TypeError(`The function of adopt.${name} must return a boolean`)
      }
      return result
    },
    { searchPath: createMigrationSearchPath(target.schemaName, []) },
  )
}

/**
 * Checks that the target schema has the structure that `steps` build, apart from the differences that `acceptDifference` accepts, throwing `StructureMismatchError` with the others.
 *
 * It runs the steps in a temporary schema of the same database and rolls them back, so that one server describes both structures: contributing/decisions/migrations/adopting-in-the-first-migration.md.
 */
async function checkAdoptedStructure(
  target: ResolvedTarget,
  steps: readonly MigrationStep[],
  acceptDifference: SchemaAdoption["acceptDifference"],
): Promise<void> {
  const { database, schemaName } = target
  const { rows } = await database.execute({
    text: `SELECT current_user,
      pg_catalog.has_database_privilege(pg_catalog.current_database(), 'CREATE'),
      EXISTS (SELECT FROM pg_catalog.pg_extension WHERE extnamespace = namespace.oid)
      FROM pg_catalog.pg_namespace AS namespace WHERE nspname = $1`,
    parameters: [schemaName],
  })
  const [ownerName, canCreateSchema, hasExtensions] = rows[0]!
  if (canCreateSchema !== "t") {
    throw new Error(
      `role ${ownerName} cannot create the temporary schema for the structure check: grant it CREATE on the database, or set adopt.checkStructure to false`,
    )
  }
  // Before the steps, since one of them may reach the target.
  const objects = await describeObjects(database, schemaName, ownerName!)
  const actual = objects.filter(({ table }) => table !== target.tableName)
  const expected = await describeExpectedStructure(target, steps, hasExtensions === "t")
  const differences = diffStructures(expected, actual).filter(
    difference => !isAcceptedDifference(difference, acceptDifference),
  )
  if (differences.length > 0) {
    throw new StructureMismatchError(
      `its structure differs from the one that the migration builds (- migration, + schema):\n${formatStructureDifferences(differences)}`,
      differences,
    )
  }
}

/**
 * Describes the structure that `steps` build, as if they had built it in the target schema, with an object for each extension that they create.
 *
 * With `hasExtensions`, the search path of the steps lists the target schema after the temporary one, since the steps may use the extensions that it has, such as `citext` in `public`.
 * Without them, it leaves the target schema out, so that a name that the temporary schema lacks fails instead of reaching the target.
 */
async function describeExpectedStructure(
  target: ResolvedTarget,
  steps: readonly MigrationStep[],
  hasExtensions: boolean,
): Promise<StructureObject[]> {
  const { database, schemaName } = target
  const laterSchemas = hasExtensions
    ? target.searchPath
    : target.searchPath.filter(name => name !== schemaName)
  const expected: StructureObject[] = []
  await runInTemporarySchema(database, createTemporarySchemaName(), laterSchemas, async schema => {
    const extensions = new Set(await readExtensions(database))
    const migrationDatabase = toMigrationDatabase(database)
    try {
      // Loading a migration requires a step with `adopt` to be its only step.
      await runChange(migrationDatabase, steps[0]!.up)
    } catch (error) {
      throw new StepError("", { cause: error })
    }
    const objects = await describeObjects(database, schema.name, schema.ownerName)
    // The transaction rolls the setting back.
    await database.script("SET LOCAL quote_all_identifiers = off")
    const { rows } = await database.execute({
      text: "SELECT pg_catalog.quote_ident($1)",
      parameters: [schemaName],
    })
    const quotedName = rows[0]![0]!
    // Nothing but a reference to the temporary schema has its random name.
    const nameTarget = (text: string) => text.replaceAll(schema.name, () => quotedName)
    for (const object of objects) {
      expected.push({
        ...object,
        ...(object.variant === undefined ? {} : { variant: nameTarget(object.variant) }),
        definition: nameTarget(object.definition),
      })
    }
    // The descriptions leave out the objects of extensions, so an extension that the target lacks would go unnoticed.
    for (const name of await readExtensions(database)) {
      if (!extensions.has(name)) {
        expected.push({ object: "extension", name, definition: `extension ${name}` })
      }
    }
  })
  return expected
}

/** Describes the objects of schema `schemaName` for comparing schemas, without the schema itself, whose owner and privileges no migration sets. */
async function describeObjects(
  database: Database,
  schemaName: string,
  ownerName: string,
): Promise<StructureObject[]> {
  const objects = await describeComparableSchema(database, schemaName, ownerName)
  return objects.filter(({ object }) => object !== "schema")
}

/** Reads the names of the extensions of the database. */
async function readExtensions(database: Database): Promise<string[]> {
  const { rows } = await database.execute({
    text: "SELECT extname FROM pg_catalog.pg_extension ORDER BY extname",
    parameters: [],
  })
  return rows.map(row => row[0]!)
}
