import type { ColumnRefNode, SourceNode } from "../../ast/nodes"

import type { CompileContext } from "./context"

/**
 * Sources visible at a position of the statement: the last declared one, and through `outer` those declared before it that are visible from it.
 *
 * A source declared elsewhere in the statement, such as in a sibling subquery, has an alias but is not in the scope, so a reference to it is rejected.
 */
export interface Scope {
  readonly source: SourceNode
  readonly alias: string
  readonly outer: Scope | undefined
}

/**
 * Declares a source of `FROM` on top of `outer` with a new alias, and adds it to the sources of the definition of `WITH` that `context` compiles.
 *
 * It rejects a source already visible there, such as a query nested in itself: a column reference could not tell its occurrences apart.
 */
export function declareSource(
  context: CompileContext,
  outer: Scope | undefined,
  source: SourceNode,
): Scope {
  // A derived source that replaces an occurrence of a table is ambiguous where the occurrence or another source that replaces it is visible.
  if (
    findSource(outer, source) !== undefined ||
    (source.kind === "derived" &&
      source.replaces !== undefined &&
      findSource(outer, source.replaces) !== undefined)
  ) {
    throw createAmbiguousError(source)
  }
  context.definition?.sources.add(getOccurrence(source))
  const name =
    source.kind === "table" ? source.table.name : (source.replaces?.table.name ?? "subquery")
  return { source, alias: context.createAlias(name), outer }
}

/**
 * Rejects a read of a definition of `WITH` where `scope` has one of `sources`, the occurrences that the definition and those that it reads declare, as `getOccurrence` gives them.
 *
 * `declareSource` rejects a subquery there for the same reason: a column reference could mean either occurrence.
 */
export function checkDefinedSources(
  scope: Scope | undefined,
  sources: ReadonlySet<SourceNode>,
): void {
  for (let current = scope; current; current = current.outer) {
    if (sources.has(getOccurrence(current.source))) {
      throw createAmbiguousError(current.source)
    }
  }
}

/** Returns the occurrence by which the references to the columns of `source` find it: the one that it replaces, or the source itself. */
function getOccurrence(source: SourceNode): SourceNode {
  return source.kind === "derived" && source.replaces !== undefined ? source.replaces : source
}

/** Creates the error of `source`, which is declared where it is visible. */
function createAmbiguousError(source: SourceNode): Error {
  return new Error(
    `An occurrence of ${describeSource(source)} appears where it is already visible, so its column references would be ambiguous`,
  )
}

/**
 * Returns the declared source that a column reference reads in `scope`: its source, or a derived source that replaces it; rejects a source that is not visible there.
 *
 * In a definition of `WITH` of `context`, the error of a source that its read sees tells how to read it.
 */
export function resolveSource(
  context: CompileContext,
  scope: Scope | undefined,
  column: ColumnRefNode,
): Scope {
  const declared = findSource(scope, column.source)
  if (declared === undefined) {
    for (let { definition } = context; definition; definition = definition.outer) {
      if (findSource(definition.scope, column.source) !== undefined) {
        throw new Error(
          `The query of cte cannot read column "${column.key}" of ${describeSource(column.source)}, which is of a query around it; pass the query to from instead of cte`,
        )
      }
    }
    throw new Error(
      `Column "${column.key}" of ${describeSource(column.source)} refers to a source that is not visible where it is used`,
    )
  }
  return declared
}

/** Returns the declared source of `scope` that is `source` or replaces it, or `undefined` when the source is not visible there. */
function findSource(scope: Scope | undefined, source: SourceNode): Scope | undefined {
  for (let current = scope; current; current = current.outer) {
    const declared = current.source
    if (declared === source || (declared.kind === "derived" && declared.replaces === source)) {
      return current
    }
  }
  return undefined
}

function describeSource(source: SourceNode): string {
  if (source.kind === "derived") {
    return "a subquery"
  }
  const { kind, name } = source.table
  return `${kind} "${name}"`
}
