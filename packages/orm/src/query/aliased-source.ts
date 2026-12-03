import type { AliasColumnNode, AliasNode, NameNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import { toExpression } from "../expression/expression"
import { getColumnName } from "../table/column"
import type { ColumnShape } from "../table/table"

/** Node that SQL text interpolates for a source that it names by an alias: the name of a table with the alias, or the alias alone. */
type AliasedSourceNode = (NameNode | AliasNode) & { readonly alias: string }

/**
 * Source that SQL text names by an alias, which SQL text interpolates as its node `Node`: the base of a table of `aliasOf` and of rows of `rowsOf`.
 *
 * Each own property is the reference to a column under the key of the column.
 * Its node is a private field, which also makes its type nominal, so that types reject a spread of the references, which `instanceof` does not tell as such a source.
 */
export class AliasedSource<out Node extends AliasedSourceNode> {
  readonly #node: Node

  /** Creates the source that interpolates `node`, with a reference to each column of `columns` qualified by the alias of the node. */
  constructor(node: Node, columns: ColumnShape) {
    this.#node = node
    const { alias } = node
    for (const key of Object.keys(columns)) {
      const column = columns[key]!
      ;(this as Record<string, unknown>)[key] = toExpression(
        createNode<AliasColumnNode>({
          kind: "aliasColumn",
          alias,
          name: getColumnName(column, key),
        }),
        column.type,
      )
    }
    Object.freeze(this)
  }

  /** Returns the node that SQL text interpolates for `source`. */
  static getNode<Node extends AliasedSourceNode>(source: AliasedSource<Node>): Node {
    return source.#node
  }
}
