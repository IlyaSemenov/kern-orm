// Contract of the column of the `softDelete` option of a table, which holds when a record was deleted.

import { getColumnName } from "./column"
import type { ColumnShape } from "./table"

// `now()` in a column of `timestamp` would depend on the time zone of the session.
/** SQL types of the column: `timestamptz`, also with a precision. */
const softDeleteTypes = /^timestamptz(?:\(\d+\))?$/

/**
 * Checks that `key` names a column of table `name` of `columns` that can mark its deleted records: a nullable one of `timestamptz` without a default of the database or of kern-orm.
 *
 * A default could mark a record as deleted on an ordinary insert or update, so no other key of its physical column has one either.
 */
export function checkSoftDelete(name: string, columns: ColumnShape, key: unknown): void {
  if (typeof key !== "string" || !Object.hasOwn(columns, key)) {
    throw new Error(`The softDelete option of table "${name}" names unknown column "${key}"`)
  }
  const column = columns[key]!
  const { type } = column
  if (!softDeleteTypes.test(type.sqlType)) {
    throw new Error(
      `Column "${key}" of the softDelete option of table "${name}" must be of type timestamptz, not ${type.sqlType}`,
    )
  }
  if (!type.isNullable) {
    throw new Error(
      `Column "${key}" of the softDelete option of table "${name}" must be nullable, since NULL marks a record that is not deleted`,
    )
  }
  const columnName = getColumnName(column, key)
  for (const other of Object.keys(columns)) {
    if (getColumnName(columns[other]!, other) !== columnName) {
      continue
    }
    const { attributes } = columns[other]!
    if (
      attributes.hasDefault ||
      attributes.default !== undefined ||
      attributes.defaultOnUpdate !== undefined
    ) {
      const subject =
        other === key
          ? `Column "${key}" of the softDelete option of table "${name}"`
          : `Column "${other}" of table "${name}", which is the same database column as "${key}" of the softDelete option,`
      throw new Error(
        `${subject} must have no default, which could mark an inserted or updated record as deleted`,
      )
    }
  }
}
