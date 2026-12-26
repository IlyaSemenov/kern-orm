import { defineTextType, schemaFollowing } from "../type"

// A name without a schema is in that of the statement: contributing/decisions/schemas/postgresql-schema-of-an-enum.md
/**
 * Creates a type of an existing PostgreSQL enum of `values`.
 *
 * `name` is SQL text, so quote a name that has capital letters or special characters, such as `enum('"FormStatus"', values)`.
 * It may name the PostgreSQL schema of the enum, such as `app.form_status`; without it, PostgreSQL finds the enum through `search_path`.
 */
export function enumOf<const Values extends readonly string[]>(name: string, _values: Values) {
  return defineTextType(
    // Enums have no type parameters, so a name with parentheses, such as a quoted one, is the cast type as it is.
    { sqlType: name, castType: name },
    { [schemaFollowing]: !hasSchema(name) },
  ).of<Values[number]>()
}

/** Tells whether `name`, the SQL of the name of a type, names its schema: it has a dot outside quoted names. */
function hasSchema(name: string): boolean {
  return name.replaceAll(/"[^"]*"/g, "").includes(".")
}
