// Bare names of columns in SQL text: the physical name of a column of a table of `aliasOf` or of rows of `rowsOf` without the alias, for the places where PostgreSQL takes the name of a column alone.

import type { AnyExpression, UntypedExpression } from "../expression/expression"
import { isExpression, toNode } from "../expression/expression"
import { identifier } from "../expression/sql"

/**
 * Creates a SQL fragment of the physical name of a column of a table of `aliasOf` or of rows of `rowsOf`, quoted and without the alias, such as `"run_at"` for `columnNameOf(j.runAt)`, for the places of a statement of SQL text where PostgreSQL takes the name of a column alone.
 *
 * Such places are the column list of `INSERT INTO ${j} (...)`, a target of `UPDATE ${j} SET ... = ...`, the columns of `ON CONFLICT (...)`, and the name after `AS` in the list of `RETURNING` of a common table expression whose rows `rowsOf` names.
 *
 * `column` is the property of a column of such a table or rows.
 * The function rejects another value, such as a reference to a column in the callback of a query or an expression such as `j.id.add(1)`; an expression that simplifies to the column, such as `and(TRUE, j.active)`, gives its name.
 */
export function columnNameOf(column: AnyExpression): UntypedExpression {
  const node = isExpression(column) ? toNode(column) : undefined
  if (node?.kind !== "aliasColumn") {
    throw new TypeError(
      "columnNameOf takes a column of a table of aliasOf or of rows of rowsOf, such as j.runAt",
    )
  }
  return identifier(node.name)
}
