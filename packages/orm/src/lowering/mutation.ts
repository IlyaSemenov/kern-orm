// Lowering of a mutation to its INSERT, UPDATE, or DELETE statement.

import type {
  AssignmentNode,
  ConflictNode,
  ExpressionNode,
  MutationStatementNode,
} from "../ast/nodes"
import type { MutationNode } from "../query/node"
import { addColumnDefaults, addUpdateDefaults } from "../query/values"
import type { AnyRowSource } from "../table/table"

import type { LoweringContext } from "./context"
import { lowerEach, lowerExpression, lowerFilters, lowerValue } from "./expression"
import { createRecordTemplate, getSqlFields, lowerProjections } from "./projection"
import { readFields } from "./read"

/**
 * Lowers a mutation to its statement, replacing the queries in its expressions, and packing the rows of each nested query of `RETURNING` into the value of its field, or selecting the value of a nested aggregate query, as a select list does.
 *
 * The statement reads each scalar field of `RETURNING` by the read expression of its type, if the type has one.
 */
export function lowerMutation(node: MutationNode, context: LoweringContext): MutationStatementNode {
  const { target, returning, rows, value, conversion } = node
  const recordTemplate = returning === undefined ? undefined : createRecordTemplate(returning)
  const lowered =
    returning === undefined
      ? undefined
      : readFields(lowerProjections(getSqlFields(returning), context))
  switch (node.kind) {
    case "insert": {
      // Defaults of kern-orm are added when the insert runs, as the database adds its own, so that the mutation keeps the records as given, which `merge` reads.
      const inserted = addColumnDefaults(target.table, node)
      const values = lowerEach(inserted.values, context, lowerRow)
      const conflict = lowerConflict(node.conflict, target.table, context)
      // Without defaults of kern-orm, queries, and fixed fields, the fields are already projections and the node is the statement.
      if (lowered === returning && values === node.values && conflict === node.conflict) {
        return node as MutationStatementNode
      }
      return Object.freeze({
        kind: "insert",
        target,
        columns: inserted.columns,
        values,
        conflict,
        returning: lowered,
        recordTemplate,
        conversion,
        rows,
        value,
      })
    }
    case "update": {
      // Defaults of updates are added when the update runs, as those of an insert are.
      const set = lowerEach(addUpdateDefaults(target.table, node.set), context, lowerAssignment)
      const filters = lowerFilters(node.filters, context)
      if (lowered === returning && set === node.set && filters === node.filters) {
        return node as MutationStatementNode
      }
      return Object.freeze({
        kind: "update",
        target,
        set,
        filters,
        returning: lowered,
        recordTemplate,
        conversion,
        rows,
        value,
      })
    }
    case "delete": {
      const filters = lowerFilters(node.filters, context)
      if (lowered === returning && filters === node.filters) {
        return node as MutationStatementNode
      }
      return Object.freeze({
        kind: "delete",
        target,
        filters,
        returning: lowered,
        recordTemplate,
        conversion,
        rows,
        value,
      })
    }
    default:
      return node satisfies never
  }
}

/** Lowers a row of `VALUES` of an insert, whose `undefined` stands for `DEFAULT`. */
function lowerRow(
  row: readonly (ExpressionNode | undefined)[],
  context: LoweringContext,
): readonly (ExpressionNode | undefined)[] {
  return lowerEach(row, context, lowerValue)
}

/** Lowers the action of `ON CONFLICT` of an insert into `table`: its condition, and the values of an update, adding the defaults of updates apart from the columns of the key of the conflict; a conflict without such defaults and queries stays as it is. */
function lowerConflict(
  conflict: ConflictNode | undefined,
  table: AnyRowSource,
  context: LoweringContext,
): ConflictNode | undefined {
  if (conflict === undefined) {
    return undefined
  }
  const { target, action } = conflict
  switch (action.kind) {
    case "skip":
      return conflict
    case "keep": {
      const where = action.where && lowerExpression(action.where, context)
      return where === action.where
        ? conflict
        : Object.freeze({ target, action: Object.freeze({ kind: "keep", where }) })
    }
    case "update": {
      const { excluded } = action
      const keyColumns = target === "singleton" ? undefined : target
      const set = lowerEach(
        addUpdateDefaults(table, action.set, keyColumns),
        context,
        lowerAssignment,
      )
      const where = action.where && lowerExpression(action.where, context)
      return set === action.set && where === action.where
        ? conflict
        : Object.freeze({ target, action: Object.freeze({ kind: "update", set, excluded, where }) })
    }
    default:
      return action satisfies never
  }
}

function lowerAssignment(assignment: AssignmentNode, context: LoweringContext): AssignmentNode {
  const value = lowerExpression(assignment.value, context)
  return value === assignment.value ? assignment : Object.freeze({ key: assignment.key, value })
}
