import { sqlText } from "kern-db"
import type { SqlFragment } from "kern-db/builder"
import { isSqlFragment } from "kern-db/builder"

/** SQL that a migration helper takes, such as a definition, a default, or a condition: a string of SQL, such as `"text NOT NULL"`, or a fragment of `kern-db` without parameters, such as `literal(name)`. */
export type SqlInput = string | SqlFragment

/**
 * Gives SQL that a helper takes as a string: a string as it is, and the rendered text of a fragment.
 *
 * It throws for a fragment with a parameter, and for a value that is neither a string nor a fragment, such as a fragment of another copy of `kern-db`.
 */
export function toSqlText(value: SqlInput): string {
  if (typeof value === "string") {
    return value
  }
  // `sqlText` is also a template tag, which would take an array of strings for a template.
  if (isSqlFragment(value)) {
    return sqlText(value)
  }
  throw new TypeError(
    "Expected SQL as a string or a SQL fragment of the kern-db that kern-migrations imports",
  )
}

/** Tells whether `value` is a string or a fragment of the `kern-db` of this package, rather than an object of options in place of SQL, such as a column of `addColumn` with `initialDefault`; a fragment with a parameter fails only when it is rendered. */
export function isSqlInput(value: unknown): value is SqlInput {
  return typeof value === "string" || isSqlFragment(value)
}

/**
 * Quotes `body` as a dollar-quoted string constant, such as the body of a `DO` block.
 *
 * Its tag is the first of `$$`, `$_$`, `$__$`, and so on that `body` does not contain, so that `body` cannot end the constant; `body` must neither start nor end with `$`.
 */
export function quoteDollar(body: string): string {
  let tag = "$$"
  while (body.includes(tag)) {
    tag = `$${"_".repeat(tag.length - 1)}$`
  }
  return `${tag}${body}${tag}`
}

/**
 * Ends `sql` of a user with a line break when it contains `--`, so that a line comment at its end does not comment out what the helper writes after it, such as a comma, `DEFAULT`, or `)`.
 *
 * Other SQL stays on its line, since `--` rarely appears in a type, a default, or a definition.
 */
export function endLineComment(sql: string): string {
  return sql.includes("--") ? `${sql}\n` : sql
}
