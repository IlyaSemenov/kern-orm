// Statements of transaction control that the database sends by itself.

import type { SqlStatement, TextValue } from "../driver"

/**
 * Statement that the database sends to start or end a transaction or a savepoint, such as `BEGIN` or `RELEASE SAVEPOINT kern_1`.
 *
 * Its class tells it from the statements of the application without parsing the text, see `kind` of `StatementEvent`.
 */
export class TransactionStatement implements SqlStatement {
  readonly text: string
  readonly parameters: readonly TextValue[] = []

  constructor(text: string) {
    this.text = text
  }
}
