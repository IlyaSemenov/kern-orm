// Codecs of node-postgres: contributing/decisions/drivers/choice-of-orchid-codecs.md

import type { TextValue } from "kern-db"
import { Adapter as NodePostgresAdapter } from "orchid-orm/node-postgres"
import pg from "pg"

import type { OrchidCodecs } from "../codecs"
import { createCodecs } from "../codecs"
import type { GetParser } from "../executor"

export type { OrchidCodecs }

/** Parsers of result values by the type of their column, such as `types` of `pg`. */
export interface TypeParsers {
  /** Returns the parser of the text values of the PostgreSQL type with the OID `oid`. */
  // `any`, since the types of `pg` declare parsers that take a string and parsers that take a number.
  getTypeParser(oid: number, format: "text"): (value: any) => unknown
}

/** Options of `nodePostgresCodecs`. */
export interface NodePostgresCodecsOptions {
  /**
   * Parsers of the values of results, `types` of `pg` by default, with the parsers that `setTypeParser` set.
   *
   * Pass the `types` of your copy of `pg` when the package resolves another one.
   * As in Orchid over node-postgres, they do not apply to `date`, `timestamp`, `timestamptz`, `point`, and `circle`, whose values are always PostgreSQL text.
   */
  types?: TypeParsers
}

/** `prepareValue` of `pg`, which its types omit; it returns `undefined` for an object that JSON leaves out, such as one whose `toJSON` returns `undefined`. */
const { prepareValue } = (
  pg as unknown as {
    utils: { prepareValue: (value: unknown) => string | Buffer | null | undefined }
  }
).utils

/** OIDs of the types whose values Orchid keeps as text over node-postgres, whatever parsers `pg` has: `defaultTypeParsers` of `pqb/node-postgres`, which does not export them. */
const textTypes: ReadonlySet<number> = /* @__PURE__ */ new Set([
  600, // point
  718, // circle
  1082, // date
  1114, // timestamp
  1184, // timestamptz
])

const keepText = (value: string) => value

/**
 * Creates the codecs for the `codecs` option of `createOrchidInterop` with which Orchid queries serialize parameters and parse results by `pg`, as over `orchid-orm/node-postgres`.
 *
 * Unlike over node-postgres, a binary parameter, such as a `Buffer`, is sent as the text of a `bytea`, which a parameter of another type stores as that text or rejects.
 * The queries still run on the postgres.js pool, and `connection` takes the options of postgres.js.
 */
export function nodePostgresCodecs({
  types = pg.types,
}: NodePostgresCodecsOptions = {}): OrchidCodecs {
  const getParser: GetParser = oid =>
    textTypes.has(oid) ? keepText : types.getTypeParser(oid, "text")
  return createCodecs({
    driverAdapter: NodePostgresAdapter,
    createRunner: database => async (text, values) => {
      const result = await database.execute({ text, parameters: encodeParameters(values) })
      return { result, getParser }
    },
  })
}

/**
 * Serializes parameters as `pg` does.
 *
 * `pg` sends a `Buffer` in the binary format of its parameter, which Kern does not have, so a buffer becomes the text of a `bytea`.
 */
function encodeParameters(values: readonly unknown[]): TextValue[] {
  const parameters: TextValue[] = []
  for (const value of values) {
    // `pg` sends `undefined` as NULL too.
    const prepared = prepareValue(value) ?? null
    parameters.push(Buffer.isBuffer(prepared) ? `\\x${prepared.toString("hex")}` : prepared)
  }
  return parameters
}
