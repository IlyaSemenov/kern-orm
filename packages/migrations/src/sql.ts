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
