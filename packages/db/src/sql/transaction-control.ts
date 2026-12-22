// Recognizes statements of SQL text that control transactions, for adapters that run the SQL of another library on a database.

// Sticky keywords of PostgreSQL that match only a whole word: a character that may continue an identifier must not follow.
/** First keyword of a statement that begins or ends a transaction or a savepoint, apart from `PREPARE TRANSACTION`. */
const transactionCommand =
  /(?:abort|begin|commit|end|release|rollback|savepoint|start)(?![\w$\u0080-\uffff])/iy
const prepareKeyword = /prepare(?![\w$\u0080-\uffff])/iy
const transactionKeyword = /transaction(?![\w$\u0080-\uffff])/iy
const asKeyword = /as(?![\w$\u0080-\uffff])/iy

/**
 * Tells whether a statement begins or ends a transaction or works with a savepoint, such as `COMMIT` or `ROLLBACK TO SAVEPOINT a`, so that an adapter of another library rejects it before it ends a transaction of the database.
 *
 * The text must hold one statement, as `execute` of a driver takes it: every such statement of PostgreSQL starts with its keywords, so the leading keywords after whitespace, comments, and empty statements recognize it.
 * Statements that change settings, such as `SET TRANSACTION`, are not transaction control.
 */
// Settings stay with the author of the SQL, since other statements change them too: contributing/decisions/transactions/transaction-control-in-sql-text.md
export function isTransactionControl(text: string): boolean {
  // PostgreSQL drops empty statements before the one statement that the extended protocol allows.
  let index = skipWhitespaceAndComments(text, 0)
  while (text[index] === ";") index = skipWhitespaceAndComments(text, index + 1)
  return matchesAt(transactionCommand, text, index) || isPrepareTransaction(text, index)
}

/**
 * Whether the statement at `index` is `PREPARE TRANSACTION`, which a string constant follows.
 * `PREPARE` of a statement named `transaction` is followed by `AS` or the list of its parameter types instead.
 */
function isPrepareTransaction(text: string, index: number): boolean {
  if (!matchesAt(prepareKeyword, text, index)) return false
  index = skipWhitespaceAndComments(text, prepareKeyword.lastIndex)
  if (!matchesAt(transactionKeyword, text, index)) return false
  index = skipWhitespaceAndComments(text, transactionKeyword.lastIndex)
  return text[index] !== "(" && !matchesAt(asKeyword, text, index)
}

/** Whether the sticky `pattern` matches at `index`; on a match, its `lastIndex` is the end of the match. */
function matchesAt(pattern: RegExp, text: string, index: number): boolean {
  pattern.lastIndex = index
  return pattern.test(text)
}

/** Index of the first character at or after `index` outside the whitespace and comments of PostgreSQL, whose block comments nest. */
function skipWhitespaceAndComments(text: string, index: number): number {
  while (index < text.length) {
    const char = text[index]!
    if (
      char === " " ||
      char === "\t" ||
      char === "\n" ||
      char === "\r" ||
      char === "\f" ||
      char === "\v"
    ) {
      index++
    } else if (text.startsWith("--", index)) {
      index += 2
      while (index < text.length && text[index] !== "\n" && text[index] !== "\r") index++
    } else if (text.startsWith("/*", index)) {
      index += 2
      for (let depth = 1; depth > 0 && index < text.length;) {
        if (text.startsWith("/*", index)) {
          depth++
          index += 2
        } else if (text.startsWith("*/", index)) {
          depth--
          index += 2
        } else {
          index++
        }
      }
    } else {
      break
    }
  }
  return index
}
