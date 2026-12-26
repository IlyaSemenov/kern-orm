// Exports values of inferred types from a module that imports only `kern-orm/db/builder`, as a module of a query builder does.
// The package test also emits its declarations in a program of its own, for a consumer that cannot resolve kern-db, where they name the types of kern-db through `kern-orm/db/builder` alone.

import type {
  AnySqlQuery,
  AnyType,
  BaseDerivableType,
  StatementExecutor,
  StatementSource,
} from "kern-orm/db/builder"
import { createFieldDecodeError, encodeParameter, startSqlQuery } from "kern-orm/db/builder"

/** Selects the fields that the caller gives, whose declaration names the record that their types decode; see the file header. */
export function selectFields<F extends Record<string, AnyType>>(
  source: StatementSource,
  executor: StatementExecutor,
  fields: F,
) {
  return startSqlQuery(source, executor).select(fields)
}

/** Compiles the statement of a query; see the file header. */
export function compileQuery(query: AnySqlQuery) {
  return query.toSQL()
}

/** Executes the statement of a source, whose declaration names the result of a driver; see the file header. */
export function executeSource(source: StatementSource, executor: StatementExecutor) {
  return executor.execute(source())
}

/** Returns the columns of the result of a statement, whose declaration names the column of a driver; see the file header. */
export async function describeSource(source: StatementSource, executor: StatementExecutor) {
  return (await executor.execute(source())).columns
}

/** Methods of a query of SQL text, whose declarations name the types of their signatures; see the file header. */
export function getQueryMethods(source: StatementSource, executor: StatementExecutor) {
  const query = startSqlQuery(source, executor)
  return { select: query.select, get: query.get, pluck: query.pluck, take: query.take }
}

/** Encodes a parameter of a statement; see the file header. */
export function encodeValue(value: unknown, type: AnyType) {
  return encodeParameter(value, type)
}

/** Creates the failure of a conversion of a field; see the file header. */
export function createConversionError(path: string, cause: unknown) {
  return createFieldDecodeError(path, cause)
}

/** Methods that derive a type, whose declarations name the types of their signatures; see the file header. */
export function getTypeMethods(type: BaseDerivableType<string, string, [length: number]>) {
  const { nullable, transform, transformWithNull, withParameters } = type
  return { nullable, transform, transformWithNull, withParameters }
}
