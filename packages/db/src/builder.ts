// API for authors of query builders on top of kern-db.

export {
  checkIdentifierLength,
  cutIdentifier,
  maxCharacterBytes,
  maxIdentifierBytes,
  quoteIdentifier,
} from "./identifier"
export type { ResultMode } from "./result"
export {
  createFieldDecodeError,
  createResultDecodeError,
  isRecordKey,
  takeOnlyRow,
  toMissingResult,
  toValueRows,
} from "./result"
export type {
  AnySqlColumns,
  HasColumnsKey,
  NullableColumnsArguments,
  NullableColumnsOptions,
  PresenceKey,
  RecordOf,
  SqlColumn,
  SqlColumns,
  SqlColumnsOptions,
  SqlColumnsRecord,
} from "./sql/columns"
export { createSqlColumns } from "./sql/columns"
export { addComment, createComment } from "./sql/comment"
export type { GuaranteedColumnKeys, IsIndexKey, PickSelectedColumns } from "./selected-columns"
export type { AnyType, TypeOutput } from "./type/type"
export { decodeNull, followsSchema, isComposite, isType } from "./type/type"
export { rejectThenable } from "./utils/synchronous"
export type { ParameterBinder, SqlFragment } from "./sql/fragment"
export { isSqlFragment, renderFragment } from "./sql/fragment"
export {
  assertUntypedValue,
  bindParameter,
  encodeParameter,
  encodePreparedParameter,
  prepareParameter,
} from "./sql/parameter"
export type { StatementSource } from "./sql/query"
export { SqlQuery, startSqlQuery } from "./sql/query"
export { isTransactionControl } from "./sql/transaction-control"
// The types with which a builder declares types, rows modes, and queries of its own.
export type {
  AcceptedNull,
  AcceptedValues,
  AnyDerivableType,
  BaseDerivableType,
  DerivableTypeWithParameters,
  MappedResult,
  MappedType,
  ParameterMapping,
  typeValues,
} from "./type/type"
export type { OneRow, OneValueRows, ResultByRows, ResultRows, ValueRows } from "./result"
export type { UntypedValue } from "./sql/parameter"
export type { AnySqlQuery, InitialSqlQueryState } from "./sql/query"
// The other types that a module that imports only this entry point needs to emit its declarations, also those of the root; see contributing/decisions/packages/internal-entry-points.md.
export type {
  DriverColumn,
  DriverResult,
  SqlStatement,
  StatementExecutor,
  TextValue,
} from "./driver"
export type { ResultDecodeError } from "./result"
export type { DecodedFields, FieldTypes, SqlQueryState } from "./sql/query"
export type { DerivableType, NullTransform, TypeTransform } from "./type/type"
