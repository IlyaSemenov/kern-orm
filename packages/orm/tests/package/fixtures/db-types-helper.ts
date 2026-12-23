// Exports types derived in a module that imports only `kern-orm/db/types`, as a module of migrations does.
// The package test also emits its declarations in a program of its own, for a consumer that cannot resolve kern-db, where they name the types of kern-db through `kern-orm/db/types` alone.

import * as t from "kern-orm/db/types"

/** Nullable type; see the file header. */
export const nullableText = t.text.nullable()

/** Method of a type, whose declaration names the types of its signatures; see the file header. */
export const nullableOfText = t.text.nullable

/** Method for defining text conversions; its declaration retains the callback types. */
export const transformText = t.text.transformWithNull

/** Final conversion of a varchar whose PostgreSQL length remains configurable. */
export const optionalAlias = t.varchar.transformWithNull({
  decode: value => (value === "" ? null : value),
  encodeNull: () => "",
})

/** Type that reads `NULL` as `undefined`; see the file header. */
export const optionalText = t.text.nullable().transformWithNull({ decodeNull: () => undefined })

/** Type with PostgreSQL type parameters; see the file header. */
export const decimal = t.numeric.with(10, 2)

/** Nullable vector type of pgvector with PostgreSQL type parameters; see the file header. */
export const embedding = t.vector.with(3).nullable()

/** Type of another representation of its values; see the file header. */
export const timestamptzDate = t.timestamptz.transform({ decode: value => new Date(value) })

/** Type of narrowed values; see the file header. */
export const status = t.text.of<"draft" | "published">()

/** Nullable JSON type of a declared shape; see the file header. */
export const payload = t.jsonb.of<{ url: string }>().nullable()

/** Nullable JSON type of a declared shape that names the marker of a JSON `null` value; see the file header. */
export const markedPayload = t.jsonbWithJsonNull.of<{ url: string } | t.JsonNull>().nullable()

/** Array type of an element type with type parameters; see the file header. */
export const codes = t.array(t.varchar.with(8))

/** Type of a PostgreSQL enum; see the file header. */
export const priority = t.enum("priority", ["low", "high"])
