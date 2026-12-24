// API for authors of query builders on top of kern-db.

export {
  checkIdentifierLength,
  cutIdentifier,
  maxCharacterBytes,
  maxIdentifierBytes,
  quoteIdentifier,
  truncateIdentifier,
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
  SqlColumnsField,
  SqlColumnsOptions,
  SqlColumnsRecord,
} from "./sql/columns"
export { createSqlColumns } from "./sql/columns"
export { addComment, createComment } from "./sql/comment"
export type { GuaranteedColumnKeys, IsIndexKey, PickSelectedColumns } from "./selected-columns"
// The types that the columns of a builder name, so that a module that imports only this entry point emits its declarations.
export type { AnyType, TypeOutput } from "./type/type"
export { decodeNull } from "./type/type"
export { rejectThenable } from "./utils/synchronous"
export type { ParameterBinder } from "./sql/fragment"
export { renderFragment, SqlFragment } from "./sql/fragment"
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
