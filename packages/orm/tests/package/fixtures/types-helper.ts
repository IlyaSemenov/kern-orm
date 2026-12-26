// Exports types derived in a module that imports only `kern-orm/types`, as a module of column presets does.
// The package test also emits its declarations in a program of its own, where they name the types of the ORM through `kern-orm/types` alone.

import * as t from "kern-orm/types"

/** Nullable type; see the file header. */
export const nullableText = t.text.nullable()

/** Nullable type of numbers; see the file header. */
export const count = t.integer.nullable()

/** Type with PostgreSQL type parameters; see the file header. */
export const decimal = t.numeric.with(10, 2)

/** Type of text with PostgreSQL type parameters; see the file header. */
export const code = t.varchar.with(8)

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

/** JSON type that reads `NULL` as `undefined`; see the file header. */
export const optionalPayload = t.jsonb.nullable().transformWithNull({ decodeNull: () => undefined })

/** JSON type of converted values, whose operators keep the stored shape; see the file header. */
export const convertedPayload = t.jsonb
  .of<{ url: string }>()
  .transform({ decode: value => new URL(value.url) })

/** Method of a type, whose declaration names the types of its signatures; see the file header. */
export const nullableOfText = t.text.nullable

/** Method for defining text conversions; its declaration retains the callback types. */
export const transformText = t.text.transformWithNull

/** Final conversion of a varchar whose PostgreSQL length remains configurable. */
export const optionalAlias = t.varchar.transformWithNull({
  decode: value => (value === "" ? null : value),
  encodeNull: () => "",
})

/** Array type of an element type with type parameters; see the file header. */
export const codes = t.array(t.varchar.with(8))

/** Type of a PostgreSQL enum; see the file header. */
export const priority = t.enum("priority", ["low", "high"])

/** Column of the primary key; see the file header. */
export const id = t.uuid.primaryKey()

/** Columns of physical names, one with a default; see the file header. */
export const timestamps = {
  createdAt: t.timestamptz.columnName("created_at").hasDefault(),
  updatedAt: t.timestamptz.columnName("updated_at"),
}
