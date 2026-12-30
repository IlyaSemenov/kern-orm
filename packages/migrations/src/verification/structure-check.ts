// Comparison of the structures of two databases that `describeStructure` read, such as of production and of a database that the migrations built.

import { brandErrorClass } from "fehler"

import { checkOptions } from "../options"

import type { DatabaseStructure, StructureObject, StructureObjectKind } from "./structure"

/** What every difference between two structures tells of its object. */
interface StructureDifferenceBase {
  /**
   * Kind of the object that differs, or `column order` when the columns that both structures have are in another order.
   *
   * A minor version may add a kind, so handle others too, such as in the `default` of a `switch`.
   */
  readonly object: StructureObjectKind | "column order"
  /** Name of the object, such as of a column; for `column order`, the name of the table, view, or type. */
  readonly name: string
  /** Table, view, or type that the object is or belongs to, such as the table of an index or of the column that owns a sequence; without it, the object stands on its own, such as a function. */
  readonly table: string | undefined
}

/** Object that only the expected structure has. */
export interface MissingObject extends StructureDifferenceBase {
  readonly type: "missing"
  /** Its definition in the expected structure. */
  readonly expected: string
}

/** Object that only the actual structure has. */
export interface UnexpectedObject extends StructureDifferenceBase {
  readonly type: "unexpected"
  /** Its definition in the actual structure. */
  readonly actual: string
}

/** Object that both structures have with different definitions. */
export interface ChangedObject extends StructureDifferenceBase {
  readonly type: "changed"
  /** Its definition in the expected structure. */
  readonly expected: string
  /** Its definition in the actual structure. */
  readonly actual: string
}

/** Difference between an expected structure, such as the one that the migrations build, and an actual one, such as of production. */
export type StructureDifference = MissingObject | UnexpectedObject | ChangedObject

/** Decides whether a structure may have a difference: `true` accepts it, and for a table, a view, or a type that only one structure has also its own objects, such as constraints and triggers. */
export type AcceptDifference = (difference: StructureDifference) => boolean

/** Options of `checkStructure`. */
export interface CheckStructureOptions {
  /** Decides about each difference whether the check accepts it, such as a view that production has for reports; by default, it accepts none. */
  acceptDifference?: AcceptDifference
}

/** Error of `checkStructure` for structures that differ. */
export class StructureMismatchError
  extends /* @__PURE__ */ brandErrorClass(Error, "kern-migrations.StructureMismatchError")
{
  override readonly name = "StructureMismatchError"
  /** Differences that the check does not accept, in the order of their definitions. */
  readonly differences: readonly StructureDifference[]

  constructor(message: string, differences: readonly StructureDifference[]) {
    super(message)
    this.differences = differences
  }
}

/**
 * Checks that structure `actual`, such as of production, equals structure `expected`, such as of a database that the migrations built, apart from the differences that `acceptDifference` accepts.
 *
 * It throws `StructureMismatchError` with the other differences, whose message gives their definitions: `-` for the expected ones and `+` for the actual ones.
 * It throws `Error` for structures of schemas of different names, whose definitions name their schemas, or of different major versions of PostgreSQL, which format definitions differently.
 */
export function checkStructure(
  actual: DatabaseStructure,
  expected: DatabaseStructure,
  options: CheckStructureOptions = {},
): void {
  checkOptions("checkStructure", options, { acceptDifference: true })
  if (actual.schemaName !== expected.schemaName) {
    throw new Error(
      `Cannot compare the structures of schemas ${actual.schemaName} and ${expected.schemaName}: definitions name their schemas`,
    )
  }
  if (actual.serverVersion !== expected.serverVersion) {
    throw new Error(
      `Cannot compare structures described by PostgreSQL ${actual.serverVersion} and ${expected.serverVersion}, which format definitions differently`,
    )
  }
  const { acceptDifference } = options
  const differences = diffStructures(expected.objects, actual.objects).filter(
    difference => !isAcceptedDifference(difference, acceptDifference),
  )
  if (differences.length > 0) {
    throw new StructureMismatchError(
      `The structure of schema ${actual.schemaName} differs from the expected one (- expected, + actual):\n${formatStructureDifferences(differences)}`,
      differences,
    )
  }
}

/** Tells whether `acceptDifference` accepts `difference`, throwing `TypeError` for a result that is not a boolean, such as a promise, which would accept every difference. */
export function isAcceptedDifference(
  difference: StructureDifference,
  acceptDifference: AcceptDifference | undefined,
): boolean {
  // A function covers installations whose differences the project does not know one by one: contributing/decisions/migrations/accepting-differences-by-a-function.md.
  if (acceptDifference === undefined) {
    return false
  }
  const isAccepted: unknown = acceptDifference(difference)
  if (typeof isAccepted !== "boolean") {
    throw new TypeError("acceptDifference must return a boolean")
  }
  return isAccepted
}

/**
 * Returns the differences between the objects of structures `expected` and `actual`, such as of a schema before a migration and after its rollback, in the order of their definitions.
 *
 * It gives a table, a view, or a type that only one structure has as one difference, without its own objects, such as columns and indexes.
 * It compares the order of only those columns that both structures have, when both tell it, so that a column of one of them is one difference.
 */
export function diffStructures(
  expected: readonly StructureObject[],
  actual: readonly StructureObject[],
): StructureDifference[] {
  const expectedByKey = indexObjects(expected)
  const actualByKey = indexObjects(actual)
  const missingTables = listTablesOutside(expected, actualByKey)
  const unexpectedTables = listTablesOutside(actual, expectedByKey)
  const differences: StructureDifference[] = []
  for (const [key, expectedObject] of expectedByKey) {
    // Without this, the columns of a table would pair with those of a view that replaced it.
    if (isPartOf(expectedObject, missingTables)) {
      continue
    }
    const { object, name, table, definition } = expectedObject
    const actualObject = actualByKey.get(key)
    if (actualObject === undefined) {
      differences.push({ type: "missing", object, name, table, expected: definition })
      continue
    }
    if (actualObject.definition !== definition) {
      differences.push({
        type: "changed",
        object,
        name,
        table,
        expected: definition,
        actual: actualObject.definition,
      })
    }
    const order = diffColumnOrder(expectedObject, actualObject)
    if (order !== undefined) {
      differences.push(order)
    }
  }
  for (const [key, actualObject] of actualByKey) {
    if (!expectedByKey.has(key) && !isPartOf(actualObject, unexpectedTables)) {
      const { object, name, table, definition } = actualObject
      differences.push({ type: "unexpected", object, name, table, actual: definition })
    }
  }
  return differences.sort((left, right) =>
    compareText(getFirstDefinition(left), getFirstDefinition(right)),
  )
}

/** Kinds of objects that other objects refer to through `table`. */
const tableKinds: ReadonlySet<StructureObjectKind> = new Set([
  "foreign table",
  "materialized view",
  "table",
  "type",
  "view",
])

/** Returns the names of the tables, views, and types of `objects` that `others` lack. */
function listTablesOutside(
  objects: readonly StructureObject[],
  others: ReadonlyMap<string, unknown>,
): Set<string> {
  const names = new Set<string>()
  for (const object of objects) {
    if (tableKinds.has(object.object) && !others.has(getObjectKey(object))) {
      names.add(object.name)
    }
  }
  return names
}

/** Tells whether `object` belongs to one of `tables` rather than is one of them. */
function isPartOf(object: StructureObject, tables: ReadonlySet<string>): boolean {
  return object.table !== undefined && tables.has(object.table) && !tableKinds.has(object.object)
}

/** Returns the objects of a structure by their keys. */
function indexObjects(objects: readonly StructureObject[]): Map<string, StructureObject> {
  return new Map(objects.map(object => [getObjectKey(object), object]))
}

/** Returns the key of an object, which no other object of its structure has: its kind, table, name, and variant. */
function getObjectKey(object: StructureObject): string {
  return JSON.stringify([object.object, object.table, object.name, object.variant])
}

/** Returns the difference of the order of the columns that both `expected` and `actual` have, or `undefined` when the order is the same or one of them does not tell it. */
function diffColumnOrder(
  expected: StructureObject,
  actual: StructureObject,
): ChangedObject | undefined {
  if (expected.columns === undefined || actual.columns === undefined) {
    return undefined
  }
  const expectedNames = new Set(expected.columns)
  const actualNames = new Set(actual.columns)
  const expectedOrder = expected.columns.filter(name => actualNames.has(name))
  const actualOrder = actual.columns.filter(name => expectedNames.has(name))
  if (expectedOrder.every((name, index) => name === actualOrder[index])) {
    return undefined
  }
  const { name, table } = expected
  return {
    type: "changed",
    object: "column order",
    name,
    table,
    expected: `column order ${name} (${expectedOrder.join(", ")})`,
    actual: `column order ${name} (${actualOrder.join(", ")})`,
  }
}

/** Returns the expected definition of a difference, or the actual one when nothing is expected. */
function getFirstDefinition(difference: StructureDifference): string {
  return difference.type === "unexpected" ? difference.actual : difference.expected
}

/** Compares strings by their UTF-16 code units. */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

/** Formats the definitions of `differences`, `-` for the expected ones and `+` for the actual ones, each from a line of its own, indenting its continuation lines, such as of a function. */
export function formatStructureDifferences(differences: readonly StructureDifference[]): string {
  const lines: string[] = []
  for (const difference of differences) {
    if (difference.type !== "unexpected") {
      lines.push(formatDefinition("-", difference.expected))
    }
    if (difference.type !== "missing") {
      lines.push(formatDefinition("+", difference.actual))
    }
  }
  return lines.join("\n")
}

/** Formats a definition with its sign. */
function formatDefinition(sign: string, definition: string): string {
  return `  ${sign} ${definition.replaceAll("\n", "\n    ")}`
}
